import express, { type Request, type Response } from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync, mkdirSync, readFileSync } from 'fs';
import { timingSafeEqual, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { requireAuth, signToken, initAuth, setAuthDb, type AuthRequest } from './middleware/auth.js';
import { sanitize, safePages, safeDate, safeDaysBetween, safeIsbn, safeWorkKey, safeCurrentPage, VALID_STATUSES, MAX_NOTES } from './shared/validation.js';
import { createLoginThrottle } from './shared/loginThrottle.js';
import { computeAchievements, type AchievementStats } from './shared/achievements.js';
import { createGoogleBooks } from './shared/googleBooks.js';
import { logProgress } from './shared/readingLog.js';

function cleanFormat(value: unknown): 'paper' | 'ebook' | 'audio' | null {
  return value === 'paper' || value === 'ebook' || value === 'audio' ? value : null;
}

function cleanSeriesIndex(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 999
    && Math.round(value * 10) / 10 === value ? value : null;
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(tag => sanitize(tag).toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 20);
}

class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

function cleanPastReads(value: unknown): { date_started: string | null; date_finished: string; rating: number | null }[] {
  if (!Array.isArray(value)) return [];
  if (value.length > 100) throw new ValidationError('past_reads cannot exceed 100 reads');
  return value.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [];
    const date_finished = safeDate(entry.date_finished);
    const date_started = safeDate(entry.date_started);
    if (!date_finished || (entry.date_started != null && !date_started)
      || (date_started && date_started > date_finished)) return [];
    const rating = typeof entry.rating === 'number' && Number.isInteger(entry.rating)
      && entry.rating >= 1 && entry.rating <= 5 ? entry.rating : null;
    return [{ date_started, date_finished, rating }];
  }).sort((a, b) => a.date_finished.localeCompare(b.date_finished));
}

function parseArray(value: unknown): unknown[] {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return []; }
  }
  return Array.isArray(value) ? value : [];
}

function safeId(id: unknown): number | null {
  const n = Number(id);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function safeCoverUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? url.slice(0, 2000) : null;
  } catch { return null; }
}

// Log the real error server-side, return a generic message to the client so
// internal details (schema, file paths, stack) are never leaked.
function sendServerError(res: Response, err: unknown): void {
  if (err instanceof ValidationError) { res.status(400).json({ error: err.message }); return; }
  console.error('[server error]', err instanceof Error ? err.stack || err.message : err);
  res.status(500).json({ error: 'Internal server error' });
}

// Cost factor for password hashing. 12 is the current OWASP-recommended floor.
const BCRYPT_COST = 12;
// Fixed cost-12 hash: unknown accounts still perform the same password work.
const DUMMY_PASSWORD_HASH = '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';
const throttleOptions = { maxFailures: 10, windowMs: 15 * 60 * 1000, maxEntries: 5000 };
const loginThrottle = createLoginThrottle(throttleOptions);
// Separate namespace so a chosen username cannot affect admin provisioning.
const adminThrottle = createLoginThrottle({ ...throttleOptions, maxEntries: 1 });
const TOO_MANY_ATTEMPTS = { error: 'Too many attempts, please try again later' };

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = __dirname;
const ROOT_DIR = join(SERVER_DIR, '..');
const CLIENT_DIST = join(ROOT_DIR, 'client', 'dist');
// Use /data for persistent storage (HA addon maps this as a volume)
// Falls back to local data dir for dev
const DATA_DIR = process.env.DATA_DIR || (existsSync('/data') ? '/data' : join(ROOT_DIR, 'data'));
mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = join(DATA_DIR, 'database.sqlite');

const app = express();
app.set('trust proxy', 'loopback, linklocal, uniquelocal');
app.use(helmet());
app.use(compression());
app.use(cors({
  origin: process.env.CORS_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:8099', 'http://localhost:5173'],
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ limit: '1mb', extended: true }));

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
setAuthDb(db);

db.exec(`
  CREATE TABLE IF NOT EXISTS books (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT    NOT NULL,
    author       TEXT,
    status       TEXT    NOT NULL DEFAULT 'reading',
    rating       INTEGER,
    pages        INTEGER,
    genre        TEXT,
    language     TEXT,
    cover_url    TEXT,
    description  TEXT,
    date_started TEXT,
    date_finished TEXT,
    planned_date TEXT,
    notes        TEXT,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    username     TEXT    NOT NULL UNIQUE,
    password_hash TEXT   NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS wishlists (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    google_id  TEXT    NOT NULL,
    title      TEXT,
    author     TEXT,
    cover_url  TEXT,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, google_id)
  )
`);

db.exec(`CREATE TABLE IF NOT EXISTS reading_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, book_id INTEGER NOT NULL,
  from_page INTEGER, to_page INTEGER NOT NULL,
  at TEXT NOT NULL, last_at TEXT NOT NULL
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_reading_log_user_at ON reading_log(user_id, at)');

// Migration: add user_id column to existing books table (safe: only runs if column doesn't exist)
try { db.exec(`ALTER TABLE books ADD COLUMN user_id INTEGER DEFAULT 1`); } catch (_) { /* column already exists */ }
// Migration: add token_version column for JWT revocation on password change
try { db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch (_e) { /* already exists */ }
for (const column of ['current_page INTEGER', 'isbn TEXT', 'openlibrary_key TEXT', 'format TEXT', 'series TEXT', 'series_index REAL',
  "tags TEXT NOT NULL DEFAULT '[]'", "past_reads TEXT NOT NULL DEFAULT '[]'"]) {
  try { db.exec(`ALTER TABLE books ADD COLUMN ${column}`); } catch (_e) { /* already exists */ }
}
try { db.exec('ALTER TABLE users ADD COLUMN reading_goal INTEGER NOT NULL DEFAULT 12'); } catch (_e) { /* already exists */ }

// Database indexes for performance
db.exec('CREATE INDEX IF NOT EXISTS idx_books_user_id ON books(user_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_books_user_status ON books(user_id, status)');
db.exec('CREATE INDEX IF NOT EXISTS idx_books_updated_at ON books(updated_at)');

interface BookRow {
  id: number; title: string; author: string | null; status: string;
  rating: number | null; pages: number | null; genre: string | null;
  current_page: number | null; isbn: string | null; openlibrary_key: string | null;
  language: string | null; cover_url: string | null; description: string | null;
  date_started: string | null; date_finished: string | null;
  format: string | null; series: string | null; series_index: number | null; tags: string; past_reads: string;
  planned_date: string | null; notes: string | null;
  created_at: string; updated_at: string; user_id?: number;
}

function toBook(book: BookRow) {
  return { ...book, tags: parseArray(book.tags), past_reads: parseArray(book.past_reads) };
}

function updateBookWithLog(before: BookRow, update: () => void): BookRow {
  return db.transaction(() => {
    update();
    const after = db.prepare('SELECT * FROM books WHERE id=? AND user_id=?').get(before.id, before.user_id) as BookRow;
    try { logProgress(db, before, after); }
    catch (err) { console.warn('[reading log]', err); }
    return after;
  })();
}

// ── Auth Routes ──────────────────────────────────────────────────────────────

// Rate limiting on auth endpoints — 5 attempts per minute per IP
const authLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again after a minute' },
});

// ── Registration config ──────────────────────────────────────────────────
const REGISTRATION_ENABLED = process.env.REGISTRATION_ENABLED === 'true';
const ADMIN_KEY = process.env.ADMIN_KEY || null; // Secret key for admin endpoints
const GOOGLE_BOOKS_KEY = (process.env.GOOGLE_BOOKS_KEY || '').trim();
const BOOK_STORE_COUNTRY = /^[a-z]{2}$/i.test(process.env.BOOK_STORE_COUNTRY ?? '')
  ? process.env.BOOK_STORE_COUNTRY!.toLowerCase() : 'es';
const googleBooks = GOOGLE_BOOKS_KEY ? createGoogleBooks({ key: GOOGLE_BOOKS_KEY, country: BOOK_STORE_COUNTRY,
  baseUrl: process.env.GOOGLE_BOOKS_URL }) : null;
const googleLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

// Says why in the add-on log (a refused key answers 400 or 403). The key itself is only ever in a header.
function googleFailed(res: Response, err: unknown): void {
  console.warn('[google books]', err instanceof Error && /^Google Books/.test(err.message) ? err.message : 'request failed');
  res.status(502).json({ error: 'Google Books did not answer' });
}

app.get('/api/lookup/config', requireAuth, (_req: Request, res: Response) => {
  res.json({ google: !!googleBooks, country: BOOK_STORE_COUNTRY });
});

app.get('/api/lookup/google/isbn/:isbn', requireAuth, googleLimiter, async (req: Request, res: Response) => {
  const isbn = safeIsbn(req.params.isbn);
  if (!isbn) { res.status(400).json({ error: 'Invalid ISBN' }); return; }
  if (!googleBooks) { res.status(503).json({ error: 'Google Books is not set up' }); return; }
  try { res.json({ book: await googleBooks.byIsbn(isbn) }); }
  catch (err) { googleFailed(res, err); }
});

app.get('/api/lookup/google/search', requireAuth, googleLimiter, async (req: Request, res: Response) => {
  const q = req.query.q;
  if (typeof q !== 'string' || q.trim().length < 3 || q.trim().length > 200) {
    res.status(400).json({ error: 'Search must be 3–200 characters' }); return;
  }
  if (!googleBooks) { res.status(503).json({ error: 'Google Books is not set up' }); return; }
  try { res.json({ books: await googleBooks.search(q.trim()) }); }
  catch (err) { googleFailed(res, err); }
});

app.get('/api/auth/config', (_req: Request, res: Response) => {
  res.json({ registrationEnabled: REGISTRATION_ENABLED });
});

app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'username and password are required' });
    }
    // Check if registration is enabled
    if (username.length < 3 || username.length > 50) {
      return res.status(400).json({ error: 'username must be 3-50 characters' });
    }
    if (password.length < 8 || password.length > 256) {
      return res.status(400).json({ error: 'password must be 8-256 characters' });
    }
    if (!REGISTRATION_ENABLED) {
      return res.status(403).json({ error: 'Registration is disabled' });
    }
    const password_hash = await bcrypt.hash(password, BCRYPT_COST);
    let result;
    try {
      result = db.transaction(() => {
        return db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, password_hash);
      })();
    } catch (dbErr: unknown) {
      const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      if (msg.includes('UNIQUE') || msg.includes('unique') || msg.includes('duplicate')) {
        return res.status(409).json({ error: 'Username already exists' });
      }
      return res.status(400).json({ error: 'Registration failed' });
    }
    const token = signToken(result.lastInsertRowid as number, 0);
    res.status(201).json({ token, userId: result.lastInsertRowid });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

// ── Admin: Create user (requires ADMIN_KEY) ─────────────────────────────
app.post('/api/admin/create-user', async (req: Request, res: Response) => {
  try {
    const { adminKey, username, password } = req.body;
    if (!ADMIN_KEY) {
      return res.status(403).json({ error: 'Admin access not configured' });
    }
    // Checked before the key, or a locked endpoint would still confirm a correct guess.
    // The lock lives in memory, so a restart clears it before startup provisioning runs.
    if (adminThrottle.isLocked('admin')) return res.status(429).json(TOO_MANY_ATTEMPTS);
    const keyBuf = Buffer.from(typeof adminKey === 'string' ? adminKey : '');
    const refBuf = Buffer.from(ADMIN_KEY);
    const cmp = Buffer.alloc(refBuf.length, 0);
    keyBuf.copy(cmp, 0, 0, Math.min(keyBuf.length, refBuf.length));
    const validKey = timingSafeEqual(cmp, refBuf) && keyBuf.length === refBuf.length;
    if (!validKey) {
      adminThrottle.recordFailure('admin');
      return res.status(401).json({ error: 'Invalid admin key' });
    }
    adminThrottle.recordSuccess('admin');
    if (!username || !password) {
      return res.status(400).json({ error: 'username and password are required' });
    }
    if (username.length < 3 || username.length > 50) {
      return res.status(400).json({ error: 'username must be 3-50 characters' });
    }
    if (password.length < 8 || password.length > 256) {
      return res.status(400).json({ error: 'password must be 8-256 characters' });
    }
    const password_hash = await bcrypt.hash(password, BCRYPT_COST);
    try {
      const result = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, password_hash);
      res.status(201).json({ message: 'User created', userId: result.lastInsertRowid });
    } catch (dbErr: unknown) {
      const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      if (msg.includes('UNIQUE') || msg.includes('unique') || msg.includes('duplicate')) {
        return res.status(409).json({ error: 'Username already exists' });
      }
      return res.status(400).json({ error: 'Failed to create user' });
    }
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'username and password are required' });
    }
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'username and password must be strings' });
    }
    if (loginThrottle.isLocked(username)) return res.status(429).json(TOO_MANY_ATTEMPTS);
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as { id: number; username: string; password_hash: string; token_version: number } | undefined;
    const valid = await bcrypt.compare(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || !valid) {
      loginThrottle.recordFailure(username);
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    loginThrottle.recordSuccess(username);
    const token = signToken(user.id, user.token_version);
    res.json({ token, userId: user.id });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.post('/api/auth/change-password', authLimiter, requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password are required' });
    }
    if (newPassword.length < 8 || newPassword.length > 256) {
      return res.status(400).json({ error: 'New password must be 8-256 characters' });
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId) as { id: number; password_hash: string } | undefined;
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    const valid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    const newHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(newHash, req.userId!);
    const updated = db.prepare('SELECT token_version FROM users WHERE id = ?').get(req.userId!) as { token_version: number };
    const token = signToken(req.userId!, updated.token_version);
    res.json({ token, message: 'Password updated' });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

// Helpers (sanitize, safePages, safeDate, safeDaysBetween, VALID_STATUSES, MAX_NOTES)
// were moved to ./shared/validation.ts and are imported above.

// ── Protected Routes ──────────────────────────────────────────────────────

app.get('/api/stats', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const p = { userId };

    // Restrict both halves to this user; malformed history must never break json_each.
    const historyJson = "CASE WHEN json_valid(past_reads) THEN CASE WHEN json_type(past_reads)='array' THEN past_reads ELSE '[]' END ELSE '[]' END";
    const distinctFinished = `(status='finished' OR json_array_length(${historyJson}) > 0)`;
    const readsCTE = `WITH reads AS (
      SELECT pages, date_started, date_finished, 0 AS is_past FROM books
      WHERE user_id = $userId AND status='finished' AND date_finished IS NOT NULL
      UNION ALL
      SELECT b.pages, json_extract(h.value, '$.date_started'), json_extract(h.value, '$.date_finished'), 1
      FROM books b, json_each(${historyJson}) h
      WHERE b.user_id = $userId AND h.type='object'
    )`;
    const readTotals = db.prepare(`${readsCTE}
      SELECT COUNT(*) AS total_reads, COALESCE(SUM(is_past), 0) AS rereads_count,
        COALESCE(SUM(CASE WHEN substr(date_finished,1,4)=$year THEN 1 ELSE 0 END), 0) AS reading_goal_progress,
        COALESCE(SUM(CASE WHEN pages > 0 AND julianday(date_finished)-julianday(date_started) BETWEEN 0 AND 3650 THEN pages ELSE 0 END), 0) AS pace_pages,
        COALESCE(SUM(CASE WHEN pages > 0 AND julianday(date_finished)-julianday(date_started) BETWEEN 0 AND 3650 THEN julianday(date_finished)-julianday(date_started) ELSE 0 END), 0) AS pace_days,
        COALESCE(MIN(CASE WHEN julianday(date_finished)-julianday(date_started) >= 0 THEN julianday(date_finished)-julianday(date_started) END), 999) AS fastest_finish,
        COALESCE(MAX(CASE WHEN julianday(date_finished)-julianday(date_started) BETWEEN 0 AND 3650 THEN julianday(date_finished)-julianday(date_started) END), 0) AS slowest_finish
      FROM reads`).get({ ...p, year: String(new Date().getFullYear()) }) as {
        total_reads: number; rereads_count: number; reading_goal_progress: number; pace_pages: number; pace_days: number; fastest_finish: number; slowest_finish: number;
      };
    const goal = db.prepare('SELECT reading_goal FROM users WHERE id=?').get(userId) as { reading_goal: number };

    // ── Query 1: Master stats — single conditional-aggregation query (~17 scalar values) ──
    const m = db.prepare(`${readsCTE}
      SELECT
        COUNT(*) as total,
        COALESCE(SUM(CASE WHEN ${distinctFinished} THEN 1 ELSE 0 END), 0) as finished,
        SUM(CASE WHEN status='reading' THEN 1 ELSE 0 END) as reading,
        SUM(CASE WHEN status='planned' THEN 1 ELSE 0 END) as planned,
        SUM(CASE WHEN status='abandoned' THEN 1 ELSE 0 END) as abandoned,
        COALESCE(SUM(CASE WHEN ${distinctFinished} AND pages > 0 THEN pages END), 0) as total_pages,
        COALESCE(AVG(CASE WHEN ${distinctFinished} AND pages > 0 THEN pages END), 0) as avg_pages,
        COALESCE(AVG(CASE WHEN status='finished' AND rating IS NOT NULL THEN rating END), 0) as avg_rating,
        SUM(CASE WHEN status='finished' AND rating IS NOT NULL THEN 1 ELSE 0 END) as rated,
        SUM(CASE WHEN status='finished' AND rating >= 4 THEN 1 ELSE 0 END) as high_ratings,
        COALESCE(MAX(CASE WHEN ${distinctFinished} AND pages > 0 THEN pages ELSE 0 END), 0) as longest_book,
        COALESCE(MIN(CASE WHEN ${distinctFinished} AND pages > 0 THEN pages END), 0) as shortest_book,
        COALESCE(MAX(CASE WHEN status='finished' AND rating IS NOT NULL THEN rating ELSE 0 END), 0) as top_rated,
        (SELECT GROUP_CONCAT(DISTINCT substr(date_finished,1,7))
         FROM reads) as finished_months,
        (SELECT COUNT(DISTINCT author)
         FROM books WHERE user_id = $userId AND ${distinctFinished} AND author IS NOT NULL AND author != '') as author_count,
        (SELECT COALESCE(MAX(cnt), 0) FROM (
          SELECT COUNT(*) as cnt FROM reads
          GROUP BY substr(date_finished,1,7)
        )) as max_per_month
      FROM books WHERE user_id = $userId
    `).get(p) as {
      total: number; finished: number; reading: number; planned: number; abandoned: number;
      total_pages: number; avg_pages: number; avg_rating: number; rated: number; high_ratings: number;
      longest_book: number; shortest_book: number; top_rated: number;
      finished_months: string | null; author_count: number; max_per_month: number;
    };

    // ── Query 2: Genre distribution ──
    const genreRows = db.prepare(`
      SELECT genre, COUNT(*) as count FROM books
      WHERE user_id = $userId AND ${distinctFinished} AND genre IS NOT NULL
      GROUP BY genre ORDER BY count DESC
    `).all(p) as { genre: string; count: number }[];
    const genreDistribution = genreRows.map(g => ({ genre: g.genre, count: g.count }));
    const genreCount = genreDistribution.length;
    const maxGenreCount = Math.max(0, ...genreDistribution.map(g => g.count));

    // ── Query 3: Rating distribution — one query replaces 5 individual star-queries ──
    const ratingRows = db.prepare(`
      SELECT rating, COUNT(*) as count FROM books
      WHERE user_id = $userId AND status='finished' AND rating IS NOT NULL
      GROUP BY rating
    `).all(p) as { rating: number; count: number }[];
    const ratingMap = new Map(ratingRows.map(r => [r.rating, r.count]));
    const ratingDist = [1, 2, 3, 4, 5].map(star => ({ rating: star, count: ratingMap.get(star) || 0 }));

    // ── Query 4: Monthly reads, pages and pace (ratings remain current-book only) ──
    const monthRows = db.prepare(`${readsCTE}
      SELECT
        substr(date_finished,1,7) as month,
        COUNT(*) as books_count,
        COALESCE(SUM(CASE WHEN pages > 0 THEN pages ELSE 0 END), 0) as total_pages,
        AVG(CASE WHEN julianday(date_finished) - julianday(date_started) BETWEEN 0 AND 3650
          THEN julianday(date_finished) - julianday(date_started) END) as avg_days
      FROM reads
      GROUP BY month ORDER BY month
    `).all(p) as { month: string; books_count: number; total_pages: number; avg_days: number | null }[];

    // ── Query 5: Reading calendar ──
    const calendarRows = db.prepare(`${readsCTE}
      SELECT date_finished, COUNT(*) as count FROM reads
      GROUP BY date_finished ORDER BY date_finished
    `).all(p) as { date_finished: string; count: number }[];

    // ── Derived values ──
    const total = m.total;
    const finished = m.finished;
    const totalPages = m.total_pages;
    const avgPages = Math.round(m.avg_pages);
    const globalAvgRating = m.avg_rating > 0 ? Math.round(m.avg_rating * 10) / 10 : null;
    // Compute consecutive streak with grace period (matching client logic)
    const sortedMonths = (m.finished_months || '').split(',').filter(Boolean).sort();
    let streakWithGrace = 0;
    for (let i = 0; i < sortedMonths.length; i++) {
      if (i === 0) {
        streakWithGrace = 1;
      } else {
        const [prevY, prevM] = sortedMonths[i - 1].split('-').map(Number);
        const [currY, currM] = sortedMonths[i].split('-').map(Number);
        const prevIdx = prevY * 12 + prevM;
        const currIdx = currY * 12 + currM;
        const gap = currIdx - prevIdx;
        if (gap <= 1) streakWithGrace++;
        else streakWithGrace = 1;
      }
    }
    const currentStreak = streakWithGrace;
    const avgDaysToFinish = readTotals.pace_days > 0 ? Math.round(readTotals.pace_pages / readTotals.pace_days) : null;
    const mindSharpness = Math.min(100, Math.round(Math.sqrt(finished) * 10));
    const completionRate = (finished + m.abandoned) > 0 ? finished / (finished + m.abandoned) : 1;

    const booksPerMonth = monthRows.map(r => ({ month: r.month, count: r.books_count }));
    const pagesPerMonth = monthRows.filter(r => r.total_pages > 0).map(r => ({ month: r.month, total: r.total_pages }));
    const ratingMonths = db.prepare(`SELECT substr(date_finished,1,7) AS month, AVG(rating) AS avg_rating
      FROM books WHERE user_id=$userId AND status='finished' AND date_finished IS NOT NULL AND rating IS NOT NULL
      GROUP BY month ORDER BY month`).all(p) as { month: string; avg_rating: number }[];
    const avgRatingOverTime = ratingMonths.map(r => ({ month: r.month, avg_rating: Math.round(r.avg_rating * 10) / 10 }));
    const paceOverTime = monthRows.map(r => ({ month: r.month, avg_days: Math.round((r.avg_days || 0) * 10) / 10 }));
    const readingCalendar = calendarRows.map(r => ({ date: r.date_finished, count: r.count }));

    // ── Achievements via shared module (H4) ──
    const achievementStats: AchievementStats = {
      finished,
      totalPages,
      currentStreak,
      rated: m.rated,
      genreCount,
      authorCount: m.author_count,
      longestBook: m.longest_book,
      shortestBook: m.shortest_book,
      planned: m.planned,
      total,
      fastestFinish: readTotals.fastest_finish,
      slowestFinish: readTotals.slowest_finish,
      maxPerMonth: m.max_per_month,
      completionRate,
      maxGenreCount,
      highRatings: m.high_ratings,
      topRated: m.top_rated,
    };
    const achievements = computeAchievements(achievementStats);

    res.json({
      total_books: total, total_finished: finished, currently_reading: m.reading,
      total_reads: readTotals.total_reads, rereads_count: readTotals.rereads_count,
      reading_goal: goal.reading_goal, reading_goal_progress: readTotals.reading_goal_progress,
      total_pages: totalPages, avg_pages: avgPages,
      global_avg_rating: globalAvgRating, current_streak: currentStreak,
      reading_streak: currentStreak,
      avg_days_to_finish: avgDaysToFinish,
      mind_sharpness: mindSharpness,
      genre_distribution: genreDistribution,
      books_per_month: booksPerMonth,
      avg_rating_over_time: avgRatingOverTime,
      pages_per_month: pagesPerMonth,
      rating_distribution: ratingDist,
      pace_over_time: paceOverTime,
      reading_calendar: readingCalendar,
      achievements,
    });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.get('/api/settings', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const row = db.prepare('SELECT reading_goal FROM users WHERE id=?').get(req.userId) as { reading_goal: number };
    res.json({ reading_goal: row.reading_goal });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.patch('/api/settings', requireAuth, (req: AuthRequest, res: Response) => {
  const goal = req.body?.reading_goal;
  if (!Number.isInteger(goal) || goal < 1 || goal > 1000) {
    res.status(400).json({ error: 'reading_goal must be an integer from 1 to 1000' });
    return;
  }
  try {
    db.prepare('UPDATE users SET reading_goal=? WHERE id=?').run(goal, req.userId);
    res.json({ reading_goal: goal });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.get('/api/books', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const { status, genre, search } = req.query;
    let sql = 'SELECT * FROM books WHERE user_id = ?';
    const params: unknown[] = [req.userId];

    if (status) {
      if (!(VALID_STATUSES as readonly string[]).includes(status as string)) {
        res.status(400).json({ error: `Invalid status. Valid values: ${VALID_STATUSES.join(', ')}` });
        return;
      }
      sql += ' AND status = ?';
      params.push(status as string);
    }
    if (genre) {
      sql += ' AND genre = ?';
      params.push(genre);
    }
    if (search) {
      sql += ' AND (title LIKE ? OR author LIKE ?)';
      const term = `%${search}%`;
      params.push(term, term);
    }

    sql += ' ORDER BY created_at DESC, id DESC';

    // Pagination — limit/offset
    const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
    const offset = Math.max(parseInt(req.query.offset as string) || 0, 0);
    sql += ' LIMIT ? OFFSET ?';
    params.push(limit, offset);

    res.json((db.prepare(sql).all(...params) as BookRow[]).map(toBook));
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.get('/api/reading-log', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const rows = db.prepare(`SELECT book_id, from_page, to_page, at FROM reading_log
      WHERE user_id=? AND at >= datetime('now', '-400 days') ORDER BY at, id`).all(req.userId) as {
        book_id: number; from_page: number | null; to_page: number; at: string;
      }[];
    res.json(rows.map(row => ({ ...row, at: row.at.replace(' ', 'T') + '.000Z' })));
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.post('/api/books', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const {
      title, author, status, rating, pages, genre, language,
      cover_url, description, date_started, date_finished, planned_date, notes,
      current_page, isbn, openlibrary_key, format, series, series_index, tags, past_reads,
    } = req.body;

    // Validation
    const cleanTitle = sanitize(title);
    if (!cleanTitle) {
      res.status(400).json({ error: 'title is required' });
      return;
    }

    const cleanAuthor = sanitize(author ?? '') || null;
    const cleanNotes = sanitize(notes ?? '').slice(0, MAX_NOTES);
    const cleanDesc = sanitize(description ?? '');

    const s = (VALID_STATUSES as readonly string[]).includes(status as string) ? status as typeof VALID_STATUSES[number] : null;
    if (!s) {
      res.status(400).json({ error: status ? `Invalid status '${status}'. Valid values: ${VALID_STATUSES.join(', ')}` : `status is required. Valid values: ${VALID_STATUSES.join(', ')}` });
      return;
    }

    // Enforce date logic
    const cleanDateStarted = safeDate(date_started);
    let cleanDateFinished = safeDate(date_finished);
    // Validate date order
    if (cleanDateStarted && cleanDateFinished) {
      const ds = new Date(cleanDateStarted + 'T00:00:00');
      const df = new Date(cleanDateFinished + 'T00:00:00');
      if (ds > df) {
        res.status(400).json({ error: 'date_started cannot be after date_finished' });
        return;
      }
    }
    // Auto-set date_finished to today when marking as finished without a date
    if (s === 'finished' && !cleanDateFinished) {
      cleanDateFinished = new Date().toISOString().split('T')[0];
    }

    const cleanRating = (rating !== '' && rating != null)
      ? Math.min(5, Math.max(1, Math.round(Number(rating))))
      : null;

    const cleanPages = safePages(pages);

    const stmt = db.prepare(`
      INSERT INTO books (user_id,title,author,status,rating,pages,genre,language,cover_url,description,date_started,date_finished,planned_date,notes,current_page,isbn,openlibrary_key,format,series,series_index,tags,past_reads)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const result = stmt.run(
      req.userId,
      cleanTitle, cleanAuthor || null, s, cleanRating, cleanPages,
      sanitize(genre ?? '') || null, sanitize(language ?? '') || null,
      safeCoverUrl(cover_url),
      cleanDesc || null, cleanDateStarted, cleanDateFinished,
      safeDate(planned_date),
      cleanNotes || null, safeCurrentPage(current_page, cleanPages), safeIsbn(isbn), safeWorkKey(openlibrary_key),
      cleanFormat(format), sanitize(series).slice(0, 200) || null, cleanSeriesIndex(series_index),
      JSON.stringify(cleanTags(tags)), JSON.stringify(cleanPastReads(past_reads)),
    );
    res.status(201).json(toBook(db.prepare('SELECT * FROM books WHERE id=?').get(result.lastInsertRowid) as BookRow));
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.get('/api/books/:id', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const id = safeId(req.params.id);
    if (!id) { res.status(400).json({ error: 'Invalid book ID' }); return; }
    const book = db.prepare('SELECT * FROM books WHERE id=? AND user_id=?').get(id, req.userId) as BookRow | undefined;
    if (!book) { res.status(404).json({ error: 'Book not found' }); return; }
    res.json(toBook(book));
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

// PATCH — partial update (merges with existing)
app.patch('/api/books/:id', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const id = safeId(req.params.id);
    if (!id) { res.status(400).json({ error: 'Invalid book ID' }); return; }
    const existing = db.prepare('SELECT * FROM books WHERE id=? AND user_id=?').get(id, req.userId) as BookRow | undefined;
    if (!existing) { res.status(404).json({ error: 'Book not found' }); return; }

    if (Object.keys(req.body).length === 1 && Object.hasOwn(req.body, 'cover_url')) {
      db.prepare('UPDATE books SET cover_url=? WHERE id=? AND user_id=?')
        .run(safeCoverUrl(req.body.cover_url), id, req.userId);
      res.json(toBook(db.prepare('SELECT * FROM books WHERE id=? AND user_id=?').get(id, req.userId) as BookRow));
      return;
    }

    const {
      title, author, status, rating, pages, genre, language,
      cover_url, description, date_started, date_finished, planned_date, notes,
      current_page, isbn, openlibrary_key, format, series, series_index, tags, past_reads,
    } = req.body;

    const cleanTitle = title !== undefined
      ? (sanitize(title) || existing.title)
      : existing.title;
    const cleanAuthor = author !== undefined ? sanitize(author ?? '') || null : existing.author;
    const s = status !== undefined
      ? ((VALID_STATUSES as readonly string[]).includes(status as string) ? status as typeof VALID_STATUSES[number] : existing.status)
      : existing.status;

    const cleanRating = rating !== undefined
      ? (rating === '' || rating == null ? null : Math.min(5, Math.max(1, Math.round(Number(rating)))))
      : existing.rating;
    const cleanPages = pages !== undefined ? safePages(pages) : existing.pages;

    // Date handling: only update if explicitly provided
    const cleanDateStarted = date_started !== undefined
      ? (date_started === null ? null : safeDate(date_started))
      : existing.date_started;
    let cleanDateFinished = date_finished !== undefined
      ? (date_finished === null ? null : safeDate(date_finished))
      : existing.date_finished;
    // Auto-set date_finished to today when marking as finished without a date
    if (s === 'finished' && !cleanDateFinished) {
      cleanDateFinished = new Date().toISOString().split('T')[0];
    }

    // Validate date order if both are set
    if (cleanDateStarted && cleanDateFinished) {
      const ds = new Date(cleanDateStarted + 'T00:00:00');
      const de = new Date(cleanDateFinished + 'T00:00:00');
      if (ds > de) {
        res.status(400).json({ error: 'date_started cannot be after date_finished' });
        return;
      }
    }

    const cleanNotes = notes !== undefined
      ? (sanitize(notes ?? '').slice(0, MAX_NOTES) || null)
      : existing.notes;

    const updated = updateBookWithLog(existing, () => {
      db.prepare(`
      UPDATE books SET title=?,author=?,status=?,rating=?,pages=?,genre=?,language=?,
      cover_url=?,description=?,date_started=?,date_finished=?,planned_date=?,notes=?,current_page=?,isbn=?,openlibrary_key=?,
      format=?,series=?,series_index=?,tags=?,past_reads=?,updated_at=datetime('now') WHERE id=?`)
      .run(
        cleanTitle, cleanAuthor ?? null, s, cleanRating, cleanPages,
        genre !== undefined ? (sanitize(genre ?? '') || null) : existing.genre,
        language !== undefined ? (sanitize(language ?? '') || null) : existing.language,
        cover_url !== undefined ? safeCoverUrl(cover_url) : existing.cover_url,
        description !== undefined ? (sanitize(description ?? '') || null) : existing.description,
        cleanDateStarted, cleanDateFinished,
        planned_date !== undefined ? safeDate(planned_date) : existing.planned_date,
        cleanNotes,
        current_page !== undefined ? safeCurrentPage(current_page, cleanPages) : safeCurrentPage(existing.current_page, cleanPages),
        isbn !== undefined ? safeIsbn(isbn) : existing.isbn,
        openlibrary_key !== undefined ? safeWorkKey(openlibrary_key) : existing.openlibrary_key,
        format !== undefined ? cleanFormat(format) : existing.format,
        series !== undefined ? sanitize(series).slice(0, 200) || null : existing.series,
        series_index !== undefined ? cleanSeriesIndex(series_index) : existing.series_index,
        tags !== undefined ? JSON.stringify(cleanTags(tags)) : existing.tags,
        past_reads !== undefined ? JSON.stringify(cleanPastReads(past_reads)) : existing.past_reads,
        id,
      );
    });

    res.json(toBook(updated));
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

// PUT — full replace
app.put('/api/books/:id', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const id = safeId(req.params.id);
    if (!id) { res.status(400).json({ error: 'Invalid book ID' }); return; }
    const existing = db.prepare('SELECT * FROM books WHERE id=? AND user_id=?').get(id, req.userId) as BookRow | undefined;
    if (!existing) { res.status(404).json({ error: 'Book not found' }); return; }

    const {
      title, author, status, rating, pages, genre, language,
      cover_url, description, date_started, date_finished, planned_date, notes,
      current_page, isbn, openlibrary_key, format, series, series_index, tags, past_reads,
    } = req.body;

    const cleanTitle = sanitize(title ?? '');
    if (!cleanTitle) { res.status(400).json({ error: 'title is required' }); return; }
    const cleanAuthor = sanitize(author ?? '');
    if (!cleanAuthor) { res.status(400).json({ error: 'author is required' }); return; }

    if (!(VALID_STATUSES as readonly string[]).includes(status as string)) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }
    const s = status as typeof VALID_STATUSES[number];
    let cleanDateStarted = date_started !== undefined ? safeDate(date_started) : existing.date_started;
    let cleanDateFinished = date_finished !== undefined ? safeDate(date_finished) : existing.date_finished;
    if (cleanDateStarted && cleanDateFinished) {
      const ds = new Date(cleanDateStarted + 'T00:00:00');
      const de = new Date(cleanDateFinished + 'T00:00:00');
      if (ds > de) { res.status(400).json({ error: 'date_started cannot be after date_finished' }); return; }
    }

    const updated = updateBookWithLog(existing, () => {
      db.prepare(`
      UPDATE books SET title=?,author=?,status=?,rating=?,pages=?,genre=?,language=?,
      cover_url=?,description=?,date_started=?,date_finished=?,planned_date=?,notes=?,current_page=?,isbn=?,openlibrary_key=?,
      format=?,series=?,series_index=?,tags=?,past_reads=?,updated_at=datetime('now') WHERE id=?`)
      .run(
        cleanTitle, cleanAuthor, s,
        rating !== undefined && rating !== '' && rating != null
          ? Math.min(5, Math.max(1, Math.round(Number(rating)))) : null,
        safePages(pages),
        sanitize(genre ?? '') || null, sanitize(language ?? '') || null,
        safeCoverUrl(cover_url),
        sanitize(description ?? '') || null,
        cleanDateStarted, cleanDateFinished,
        safeDate(planned_date),
        sanitize(notes ?? '').slice(0, MAX_NOTES) || null,
        safeCurrentPage(current_page, safePages(pages)), safeIsbn(isbn), safeWorkKey(openlibrary_key),
        cleanFormat(format), sanitize(series).slice(0, 200) || null, cleanSeriesIndex(series_index),
        JSON.stringify(cleanTags(tags)), JSON.stringify(cleanPastReads(past_reads)),
        id,
      );
    });

    res.json(toBook(updated));
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

app.delete('/api/books/:id', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const id = safeId(req.params.id);
    if (!id) { res.status(400).json({ error: 'Invalid book ID' }); return; }
    const info = db.transaction(() => {
      const deleted = db.prepare('DELETE FROM books WHERE id=? AND user_id=?').run(id, req.userId);
      if (deleted.changes) db.prepare('DELETE FROM reading_log WHERE book_id=? AND user_id=?').run(id, req.userId);
      return deleted;
    })();
    if (info.changes === 0) { res.status(404).json({ error: 'Book not found' }); return; }
    res.json({ success: true });
  } catch (err: unknown) {
    sendServerError(res, err);
  }
});

// Without this, unknown /api GETs would fall through to the web page below.
app.use('/api', (_req: Request, res: Response) => { res.status(404).json({ error: 'Not found' }); });

// ── Static Files ──────────────────────────────────────────────────────────────

function serveWithNonce(distPath: string): void {
  const serveIndex = (_req: Request, res: Response): void => {
    const indexPath = join(distPath, 'index.html');
    if (!existsSync(indexPath)) { res.status(404).send('Not found'); return; }
    const nonce = randomBytes(16).toString('base64');
    const CSP = [
      "default-src 'self'",
      // script-src is nonce-only (no 'unsafe-inline') — this is the primary XSS control.
      `script-src 'self' 'nonce-${nonce}'`,
      // 'unsafe-inline' is required here because the React UI uses inline style={{...}}
      // props, which render as style="" attributes. Removing it needs all inline styles
      // refactored to CSS classes. Style-only injection is low risk given the nonce'd script-src.
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: https://covers.openlibrary.org https://archive.org https://*.us.archive.org https://*.archive.org https://books.google.com https://books.google.com/books https://images-na.ssl-images-amazon.com https://*.mzstatic.com",
      "font-src 'self' https://fonts.gstatic.com",
      "connect-src 'self' https://openlibrary.org https://covers.openlibrary.org https://itunes.apple.com https://catalogo.bne.es",
      "frame-ancestors 'none'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', CSP);
    const html = readFileSync(indexPath, 'utf-8')
      .replace(/<script\b/g, `<script nonce="${nonce}"`);
    res.send(html);
  };
  // Must precede express.static: the service worker precaches /index.html and replays
  // its response headers on every navigation, so a static copy would carry helmet's
  // default CSP and block Open Library and external covers.
  app.get('/index.html', serveIndex);
  // A service worker's own fetches obey the CSP of its script, and it proxies the web
  // fonts. Helmet's default would block them whenever the worker controls the page.
  const swPath = join(distPath, 'sw.js');
  app.use(express.static(distPath, {
    index: false,
    setHeaders: (res, filePath) => {
      if (filePath === swPath) {
        res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com");
      }
    },
  }));
  app.get('*', serveIndex);
}

// Try new client dist path first
const newClientDist = join(__dirname, '..', 'dist-client', 'dist');
if (existsSync(newClientDist)) {
  serveWithNonce(newClientDist);
} else if (existsSync(CLIENT_DIST)) {
  serveWithNonce(CLIENT_DIST);
}

const PORT = parseInt(process.env.PORT ?? '8099');
initAuth(); // Validate JWT_SECRET before starting
app.listen(PORT, '0.0.0.0', () => console.log(`Book Tracker API on http://0.0.0.0:${PORT}`));
