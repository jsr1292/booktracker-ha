import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { clientBuildExists, startServer } from './helpers.js';
import { safeIsbn, safeWorkKey, safeCurrentPage } from '../src/shared/validation.js';

let server: Awaited<ReturnType<typeof startServer>>;
let token: string;
before(async () => {
  server = await startServer();
  await server.createUser('reader');
  const login = await server.request('/api/auth/login', { username: 'reader', password: 'test-password' });
  assert.equal(login.status, 200);
  token = (await login.json()).token;
});
after(async () => { await server?.stop(); });

test('cover-only PATCH preserves every other field and stays scoped to the owner', async () => {
  const local = await startServer();
  await local.createUser('cover-owner');
  const loginOwner = await local.request('/api/auth/login', { username: 'cover-owner', password: 'test-password' });
  const headers = { Authorization: `Bearer ${(await loginOwner.json()).token}` };
  const created = await (await local.request('/api/books', { title: 'Cover patch', status: 'finished' }, headers)).json();
  const connection = new Database(join(local.dataDir, 'database.sqlite'));
  connection.prepare("UPDATE books SET date_finished='', updated_at='2020-01-01 00:00:00' WHERE id=?").run(created.id);
  try {
    const patch = (body: object, auth = headers) => fetch(`${local.url}/api/books/${created.id}`, {
      method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const cover = 'https://covers.openlibrary.org/b/id/8739161-M.jpg';
    const patched = await patch({ cover_url: cover });
    assert.equal(patched.status, 200);
    assert.equal((await patched.json()).cover_url, cover);
    const row = connection.prepare('SELECT * FROM books WHERE id=?').get(created.id) as Record<string, unknown>;
    assert.equal(row.date_finished, '');
    assert.equal(row.updated_at, '2020-01-01 00:00:00');
    const unsafe = await patch({ cover_url: 'http://example.com/cover.jpg' });
    assert.equal((await unsafe.json()).cover_url, null);
    assert.equal((connection.prepare('SELECT updated_at FROM books WHERE id=?').get(created.id) as { updated_at: string }).updated_at, row.updated_at);
    const full = await patch({ cover_url: cover, title: 'Changed' });
    assert.equal((await full.json()).title, 'Changed');
    assert.notEqual((connection.prepare('SELECT date_finished FROM books WHERE id=?').get(created.id) as { date_finished: string }).date_finished, '');
    await local.createUser('cover-other');
    const login = await local.request('/api/auth/login', { username: 'cover-other', password: 'test-password' });
    const other = { Authorization: `Bearer ${(await login.json()).token}` };
    assert.equal((await patch({ cover_url: cover }, other)).status, 404);
  } finally { connection.close(); await local.stop(); }
});

test('DATA_DIR isolates the database', () => {
  assert.ok(existsSync(join(server.dataDir, 'database.sqlite')));
});

test('reading log records PATCH and PUT, stays private, and is removed with its book', async () => {
  const local = await startServer();
  const connection = new Database(join(local.dataDir, 'database.sqlite'));
  try {
    await local.createUser('log-owner');
    await local.createUser('log-other');
    const ownerLogin = await local.request('/api/auth/login', { username: 'log-owner', password: 'test-password' });
    const owner = { Authorization: `Bearer ${(await ownerLogin.json()).token}` };
    const otherLogin = await local.request('/api/auth/login', { username: 'log-other', password: 'test-password' });
    const other = { Authorization: `Bearer ${(await otherLogin.json()).token}` };
    assert.equal((await local.request('/api/reading-log')).status, 401);
    const created = await (await local.request('/api/books', {
      title: 'Log book', status: 'reading', pages: 100, current_page: 10,
    }, owner)).json();
    const edit = (method: 'PATCH' | 'PUT' | 'DELETE', body?: object, headers = owner) =>
      fetch(`${local.url}/api/books/${created.id}`, { method,
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) });
    assert.equal((await edit('PATCH', { current_page: 30 })).status, 200);
    const first = await (await local.request('/api/reading-log', undefined, owner)).json();
    assert.equal(first.length, 1);
    assert.deepEqual({ book_id: first[0].book_id, from_page: first[0].from_page, to_page: first[0].to_page },
      { book_id: created.id, from_page: 10, to_page: 30 });
    assert.match(first[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/);
    assert.deepEqual(await (await local.request('/api/reading-log', undefined, other)).json(), []);
    await edit('PATCH', { notes: 'A note' });
    await edit('PATCH', { cover_url: 'https://example.com/cover.jpg' });
    assert.equal((await (await local.request('/api/reading-log', undefined, owner)).json()).length, 1);
    const put = await edit('PUT', { title: 'Log book', author: 'Writer', status: 'reading', pages: 100, current_page: 45 });
    assert.equal(put.status, 200);
    assert.equal((connection.prepare('SELECT to_page FROM reading_log WHERE book_id=? ORDER BY id DESC LIMIT 1').get(created.id) as { to_page: number }).to_page, 45);
    assert.equal((await edit('DELETE', undefined, other)).status, 404);
    assert.equal((connection.prepare('SELECT COUNT(*) AS n FROM reading_log WHERE book_id=?').get(created.id) as { n: number }).n, 1);
    assert.equal((await edit('DELETE')).status, 200);
    assert.deepEqual(await (await local.request('/api/reading-log', undefined, owner)).json(), []);
  } finally { connection.close(); await local.stop(); }
});

test('a log write failure does not refuse a saved page', async () => {
  const local = await startServer();
  const connection = new Database(join(local.dataDir, 'database.sqlite'));
  try {
    await local.createUser('log-failure');
    const login = await local.request('/api/auth/login', { username: 'log-failure', password: 'test-password' });
    const headers = { Authorization: `Bearer ${(await login.json()).token}` };
    const created = await (await local.request('/api/books', {
      title: 'Page survives', status: 'reading', pages: 100, current_page: 10,
    }, headers)).json();
    connection.exec('DROP TABLE reading_log');
    const response = await fetch(`${local.url}/api/books/${created.id}`, { method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ current_page: 30 }) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).current_page, 30);
    assert.equal((connection.prepare('SELECT current_page FROM books WHERE id=?').get(created.id) as { current_page: number }).current_page, 30);
  } finally { connection.close(); await local.stop(); }
});

test('Google lookup routes authenticate, hide the key, and report upstream failures safely', async () => {
  const key = 'private-test-google-key';
  const upstreamRequests: { url: string; key: string | undefined }[] = [];
  let upstreamStatus = 200;
  const upstream = createServer((req, res) => {
    upstreamRequests.push({ url: req.url ?? '', key: req.headers['x-goog-api-key'] as string | undefined });
    res.writeHead(upstreamStatus, { 'Content-Type': 'application/json' });
    res.end(upstreamStatus === 200 ? JSON.stringify({ items: [{ volumeInfo: {
      title: 'Example', authors: ['Writer'], industryIdentifiers: [{ identifier: '9780306406157' }],
    } }] }) : JSON.stringify({ error: key }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const address = upstream.address();
  assert.ok(address && typeof address !== 'string');
  const local = await startServer({ GOOGLE_BOOKS_KEY: ` ${key}\n`, BOOK_STORE_COUNTRY: 'US',
    GOOGLE_BOOKS_URL: `http://127.0.0.1:${address.port}/volumes` });
  try {
    assert.equal((await local.request('/api/lookup/google/isbn/0306406152')).status, 401);
    await local.createUser('google-reader');
    const login = await local.request('/api/auth/login', { username: 'google-reader', password: 'test-password' });
    const headers = { Authorization: `Bearer ${(await login.json()).token}` };
    const config = await local.request('/api/lookup/config', undefined, headers);
    assert.deepEqual(await config.json(), { google: true, country: 'us' });
    assert.equal((await local.request('/api/lookup/google/isbn/bad', undefined, headers)).status, 400);
    assert.equal((await local.request('/api/lookup/google/search?q=ab', undefined, headers)).status, 400);
    const found = await local.request('/api/lookup/google/isbn/0306406152', undefined, headers);
    assert.equal(found.status, 200);
    assert.equal((await found.json()).book.title, 'Example');
    assert.equal(upstreamRequests[0].key, key);
    assert.ok(!upstreamRequests[0].url.includes(key));
    upstreamStatus = 500;
    const failed = await local.request('/api/lookup/google/search?q=Example', undefined, headers);
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: 'Google Books did not answer' });
    assert.match(local.output, /Google Books answered 500/);
    assert.ok(!local.output.includes(key));
  } finally {
    await local.stop();
    await new Promise<void>((resolve, reject) => upstream.close(error => error ? reject(error) : resolve()));
  }
});

test('Google routes return 503 without a key, while config still works', async () => {
  const headers = { Authorization: `Bearer ${token}` };
  assert.deepEqual(await (await server.request('/api/lookup/config', undefined, headers)).json(), { google: false, country: 'es' });
  const response = await server.request('/api/lookup/google/search?q=Example', undefined, headers);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Google Books is not set up' });
});

test('lookup CSP permits Apple artwork and direct Apple and BNE requests', async () => {
  const local = await startServer({}, true);
  try {
    const response = await local.request('/');
    assert.equal(response.status, 200);
    const csp = response.headers.get('content-security-policy') ?? '';
    assert.match(csp, /img-src[^;]*https:\/\/\*\.mzstatic\.com/);
    assert.match(csp, /connect-src[^;]*https:\/\/itunes\.apple\.com/);
    assert.match(csp, /connect-src[^;]*https:\/\/covers\.openlibrary\.org/);
    assert.match(csp, /connect-src[^;]*https:\/\/catalogo\.bne\.es/);
  } finally { await local.stop(); }
});

test('add-on config has the Google key and country settings, and its start script mentions both', () => {
  const config = JSON.parse(readFileSync(join(process.cwd(), '../addon/config.json'), 'utf8'));
  assert.equal(config.options.google_books_key, '');
  assert.equal(config.options.book_store_country, 'es');
  assert.equal(config.schema.google_books_key, 'password?');
  assert.equal(config.schema.book_store_country, 'match(^[a-z]{2}$)?');
  const entrypoint = readFileSync(join(process.cwd(), '../addon/entrypoint.sh'), 'utf8');
  assert.match(entrypoint, /export GOOGLE_BOOKS_KEY/);
  assert.match(entrypoint, /export BOOK_STORE_COUNTRY/);
});

test('/api/stats returns 200 with a book present (GROUP_CONCAT regression)', async () => {
  const headers = { Authorization: `Bearer ${token}` };
  const created = await server.request('/api/books', {
    title: 'Regression book', status: 'finished', date_finished: '2026-10-30',
  }, headers);
  assert.equal(created.status, 201);
  const stats = await server.request('/api/stats', undefined, headers);
  assert.equal(stats.status, 200);
  assert.equal((await stats.json()).total_books, 1);
});

for (const path of ['/', '/index.html', '/sw.js']) {
  test(`${path} CSP permits required hosts (skipped only when no client build exists)`, {
    skip: clientBuildExists ? false : 'No client build exists',
  }, async () => {
    const response = await server.request(path);
    assert.equal(response.status, 200);
    const csp = response.headers.get('content-security-policy') ?? '';
    const connect = csp.split(';').find(directive => directive.trim().startsWith('connect-src')) ?? '';
    const images = csp.split(';').find(directive => directive.trim().startsWith('img-src')) ?? '';
    for (const host of path === '/sw.js'
      ? ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']
      : ['https://openlibrary.org', 'https://covers.openlibrary.org', 'https://itunes.apple.com', 'https://catalogo.bne.es']) assert.ok(connect.includes(host), csp);
    if (path !== '/sw.js') assert.ok(images.includes('https://*.mzstatic.com'), csp);
  });
}

let ipCounter = 0;
const rotatedIp = () => ({ 'X-Forwarded-For': `203.0.113.${++ipCounter}` });

test('rotating forwarded IPs cannot bypass account lock; another account can log in', async () => {
  await server.createUser('other-reader', 'test-password', rotatedIp());
  for (let i = 0; i < 10; i++) {
    const response = await server.request('/api/auth/login', {
      username: i % 2 ? ' Reader ' : 'reader', password: 'wrong-password',
    }, rotatedIp());
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Invalid credentials' });
  }
  const locked = await server.request('/api/auth/login', {
    username: 'reader', password: 'test-password',
  }, rotatedIp());
  assert.equal(locked.status, 429);
  assert.deepEqual(await locked.json(), { error: 'Too many attempts, please try again later' });
  const other = await server.request('/api/auth/login', {
    username: 'other-reader', password: 'test-password',
  }, rotatedIp());
  assert.equal(other.status, 200);
});

test('unknown usernames also accumulate failures', async () => {
  for (let i = 0; i < 10; i++) {
    const response = await server.request('/api/auth/login', {
      username: 'unknown-reader', password: 'wrong-password',
    }, rotatedIp());
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Invalid credentials' });
  }
  const response = await server.request('/api/auth/login', {
    username: 'unknown-reader', password: 'wrong-password',
  }, rotatedIp());
  assert.equal(response.status, 429);
});

test('startup can provision more than five users from one address', async () => {
  for (let i = 0; i < 6; i++) await server.createUser(`startup-${i}`);
});

test('edition and progress validators reject malformed values', () => {
  assert.equal(safeIsbn('0-306-40615-2'), '0306406152');
  assert.equal(safeIsbn('0 8044 2957 x'), '080442957X');
  assert.equal(safeIsbn('9780306406157'), '9780306406157');
  assert.equal(safeIsbn('bad'), null);
  assert.equal(safeWorkKey('/works/OL123W'), '/works/OL123W');
  assert.equal(safeWorkKey('/books/OL123M'), null);
  assert.equal(safeCurrentPage(120, 100), 100);
  assert.equal(safeCurrentPage(0, 100), null);
  assert.equal(safeCurrentPage(1.5, null), null);
});

test('legacy database rows survive the additive schema migration', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktracker-legacy-'));
  const path = join(dataDir, 'database.sqlite');
  const legacy = new Database(path);
  legacy.exec(`CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT, status TEXT NOT NULL,
    rating INTEGER, pages INTEGER, genre TEXT, language TEXT, cover_url TEXT, description TEXT,
    date_started TEXT, date_finished TEXT, planned_date TEXT, notes TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL);`);
  legacy.prepare("INSERT INTO books (id,title,status,created_at,updated_at) VALUES (1,'Old book','reading','2020-01-01','2020-01-01')").run();
  legacy.prepare("INSERT INTO users (id,username,password_hash,created_at) VALUES (1,'old','hash','2020-01-01')").run();
  legacy.close();
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: join(process.cwd()), env: { ...process.env, DATA_DIR: dataDir, PORT: '0',
      JWT_SECRET: 'migration-test-secret-at-least-thirty-two-characters', ADMIN_KEY: 'migration-test-admin' },
    stdio: 'ignore',
  });
  try {
    const deadline = Date.now() + 5000;
    let migrated = false;
    while (Date.now() < deadline) {
      const check = new Database(path);
      const columns = check.pragma('table_info(books)') as { name: string }[];
      migrated = columns.some(column => column.name === 'past_reads');
      check.close();
      if (migrated) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(migrated, 'schema was not migrated');
    const check = new Database(path);
    try {
      assert.equal((check.prepare('SELECT title FROM books WHERE id=1').get() as { title: string }).title, 'Old book');
      assert.deepEqual(check.prepare('SELECT tags, past_reads FROM books WHERE id=1').get(), { tags: '[]', past_reads: '[]' });
      assert.equal((check.prepare('SELECT reading_goal FROM users WHERE id=1').get() as { reading_goal: number }).reading_goal, 12);
      assert.ok((check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='reading_log'").get()));
      for (const column of ['current_page', 'isbn', 'openlibrary_key', 'format', 'series', 'series_index', 'tags', 'past_reads']) {
        assert.ok((check.pragma('table_info(books)') as { name: string }[]).some(info => info.name === column));
      }
    } finally { check.close(); }
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
      child.kill('SIGTERM');
      await exited;
    }
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('book progress and edition survive create, patch and put; settings stay per user', async () => {
  const headers = { Authorization: `Bearer ${token}` };
  const created = await server.request('/api/books', { title: 'Progress book', status: 'reading', pages: 100,
    current_page: 120, isbn: '0-306-40615-2', openlibrary_key: '/works/OL123W' }, headers);
  assert.equal(created.status, 201);
  const book = await created.json();
  assert.equal(book.current_page, 100);
  assert.equal(book.isbn, '0306406152');
  assert.equal(book.openlibrary_key, '/works/OL123W');
  const patch = await fetch(`${server.url}/api/books/${book.id}`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_page: null, isbn: null }) });
  assert.equal(patch.status, 200);
  assert.equal((await patch.json()).current_page, null);
  const put = await fetch(`${server.url}/api/books/${book.id}`, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Progress book', author: 'Author', status: 'reading', pages: 200, current_page: 15,
      isbn: '9780306406157', openlibrary_key: '/works/OL456W' }) });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).current_page, 15);
  assert.deepEqual(await (await server.request('/api/settings', undefined, headers)).json(), { reading_goal: 12 });
  const updated = await fetch(`${server.url}/api/settings`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ reading_goal: 37 }) });
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), { reading_goal: 37 });
  for (const reading_goal of [0, 1001, 1.5, '12']) {
    const invalid = await fetch(`${server.url}/api/settings`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ reading_goal }) });
    assert.equal(invalid.status, 400);
  }
  await server.createUser('settings-other', 'test-password', rotatedIp());
  const login = await server.request('/api/auth/login', { username: 'settings-other', password: 'test-password' }, rotatedIp());
  assert.equal(login.status, 200);
  const otherHeaders = { Authorization: `Bearer ${(await login.json()).token}` };
  assert.deepEqual(await (await server.request('/api/settings', undefined, otherHeaders)).json(), { reading_goal: 12 });
  assert.deepEqual(await (await server.request('/api/books', undefined, otherHeaders)).json(), []);
});

test('unknown API paths return 404 JSON rather than the web page', async () => {
  const response = await fetch(`${server.url}/api/wishlist`);
  assert.equal(response.status, 404);
  assert.match(response.headers.get('content-type') ?? '', /json/);
});


test('reading-depth fields round-trip and PATCH preserves omitted fields', async () => {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const fields = { format: 'ebook', series: 'Dune', series_index: 1.5, tags: ['sci-fi'],
    past_reads: [{ date_started: null, date_finished: '2025-01-03', rating: 4 }] };
  const response = await server.request('/api/books', { title: 'Depth', status: 'reading', ...fields }, headers);
  assert.equal(response.status, 201);
  const book = await response.json();
  const check = (actual: Record<string, unknown>, expected = fields) => {
    for (const key of Object.keys(expected)) assert.deepEqual(actual[key], expected[key as keyof typeof fields], key);
  };
  check(book);
  check(await (await server.request(`/api/books/${book.id}`, undefined, headers)).json());
  check((await (await server.request('/api/books', undefined, headers)).json()).find((b: {id: number}) => b.id === book.id));
  const patch = await fetch(`${server.url}/api/books/${book.id}`, { method: 'PATCH', headers, body: JSON.stringify({ notes: 'Keep fields' }) });
  check(await patch.json());
  const changed = { ...fields, format: 'audio', series: 'Other', series_index: 0, tags: ['new'], past_reads: [] };
  for (const method of ['PATCH', 'PUT']) {
    const result = await fetch(`${server.url}/api/books/${book.id}`, { method, headers,
      body: JSON.stringify({ title: 'Depth', author: 'Writer', status: 'reading', ...changed }) });
    assert.equal(result.status, 200);
    check(await result.json(), changed);
  }
  const cleared = await fetch(`${server.url}/api/books/${book.id}`, { method: 'PATCH', headers,
    body: JSON.stringify({ format: null, series: '', series_index: null, tags: null, past_reads: null }) });
  const empty = await cleared.json();
  for (const key of ['format', 'series', 'series_index']) assert.equal(empty[key], null);
  assert.deepEqual(empty.tags, []);
  assert.deepEqual(empty.past_reads, []);
});

test('reading-depth validation sanitises, caps tags and drops invalid reads', async () => {
  const headers = { Authorization: `Bearer ${token}` };
  const response = await server.request('/api/books', { title: 'Validation', status: 'reading', format: 'vinyl',
    series: `<b>${'x'.repeat(210)}</b>`, series_index: 1.23,
    tags: [' SPACE ', 'space', '<b>Mixed</b>', '', 9, 't'.repeat(45), ...Array.from({ length: 21 }, (_, i) => `tag${i}`)],
    past_reads: [null, {}, { date_finished: 'bad' }, { date_started: 'bad', date_finished: '2025-01-01' },
      { date_started: '2025-02-02', date_finished: '2025-01-01' },
      { date_finished: '2025-03-01', rating: 7 }, { date_finished: '2025-01-01', rating: 5 }] }, headers);
  assert.equal(response.status, 201);
  const book = await response.json();
  assert.equal(book.format, null);
  assert.equal(book.series.length, 200);
  assert.equal(book.series_index, null);
  assert.equal(book.tags.length, 20);
  assert.deepEqual(book.tags.slice(0, 3), ['space', 'mixed', 't'.repeat(40)]);
  assert.deepEqual(book.past_reads, [
    { date_started: null, date_finished: '2025-01-01', rating: 5 },
    { date_started: null, date_finished: '2025-03-01', rating: null },
  ]);
  for (const series_index of [-1, 1000, 1.00000000001, '2', true]) {
    const invalid = await server.request('/api/books', { title: 'Index', status: 'reading', series_index }, headers);
    assert.equal((await invalid.json()).series_index, null);
  }
});

test('history cap rejects create, patch and put without losing existing history', async () => {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const past_reads = Array.from({ length: 100 }, () => ({ date_started: null, date_finished: '2025-01-01', rating: null }));
  const body = { title: 'History cap', author: 'Writer', status: 'reading', past_reads };
  const created = await server.request('/api/books', body, headers);
  assert.equal(created.status, 201);
  const book = await created.json();
  assert.equal(book.past_reads.length, 100);
  for (const method of ['POST', 'PATCH', 'PUT']) {
    const response = await fetch(`${server.url}/api/books${method === 'POST' ? '' : `/${book.id}`}`, {
      method, headers, body: JSON.stringify({ ...body, past_reads: [...past_reads, past_reads[0]] }),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'past_reads cannot exceed 100 reads');
  }
  assert.equal((await (await server.request(`/api/books/${book.id}`, undefined, headers)).json()).past_reads.length, 100);
});

test('book responses tolerate corrupt and non-array JSON cells', async () => {
  const headers = { Authorization: `Bearer ${token}` };
  const book = await (await server.request('/api/books', { title: 'Corrupt', status: 'reading' }, headers)).json();
  const connection = new Database(join(server.dataDir, 'database.sqlite'));
  try {
    for (const cell of ['{broken', '{}', 'null', '"text"']) {
      connection.prepare('UPDATE books SET tags=?, past_reads=? WHERE id=?').run(cell, cell, book.id);
      const single = await (await server.request(`/api/books/${book.id}`, undefined, headers)).json();
      assert.deepEqual(single.tags, []);
      assert.deepEqual(single.past_reads, []);
      const list = await (await server.request('/api/books', undefined, headers)).json();
      assert.deepEqual(list.find((b: { id: number }) => b.id === book.id).past_reads, []);
    }
  } finally { connection.close(); }
});


test('stats count reads while finished-book achievements remain distinct', async () => {
  await server.createUser('reads-stats', 'test-password', rotatedIp());
  const login = await server.request('/api/auth/login', { username: 'reads-stats', password: 'test-password' }, rotatedIp());
  assert.equal(login.status, 200);
  const headers = { Authorization: `Bearer ${(await login.json()).token}` };
  const year = new Date().getFullYear();
  const body = { title: 'Three reads', status: 'finished', pages: 120, rating: 5, genre: 'Fiction',
    date_started: `${year}-03-01`, date_finished: `${year}-03-03`, past_reads: [
      { date_started: null, date_finished: `${year}-01-02`, rating: 1 },
      { date_started: `${year}-02-02`, date_finished: `${year}-02-02`, rating: 2 },
    ] };
  const created = await server.request('/api/books', body, headers);
  assert.equal(created.status, 201);
  const book = await created.json();
  const response = await server.request('/api/stats', undefined, headers);
  assert.equal(response.status, 200);
  const stats = await response.json();
  assert.equal(stats.total_finished, 1);
  assert.equal(stats.total_reads, 3);
  assert.equal(stats.rereads_count, 2);
  assert.equal(stats.reading_goal_progress, 3);
  assert.deepEqual(stats.books_per_month, [1, 2, 3].map(month => ({ month: `${year}-0${month}`, count: 1 })));
  assert.deepEqual(stats.pages_per_month, [1, 2, 3].map(month => ({ month: `${year}-0${month}`, total: 120 })));
  assert.equal(stats.achievements.find((a: {id: string}) => a.id === 'bookworm').progress, 1);
  assert.equal(stats.global_avg_rating, 5);
  assert.deepEqual(stats.genre_distribution, [{ genre: 'Fiction', count: 1 }]);
  assert.equal(stats.reading_calendar.length, 3);
  assert.equal(stats.current_streak, 3);
  assert.deepEqual(stats.avg_rating_over_time, [{ month: `${year}-03`, avg_rating: 5 }]);

  // A past-only book being re-read still counts as a distinct finished book.
  const patch = await fetch(`${server.url}/api/books/${book.id}`, { method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'reading', date_finished: null, rating: null }) });
  assert.equal(patch.status, 200);
  const rereading = await (await server.request('/api/stats', undefined, headers)).json();
  assert.equal(rereading.total_finished, 1);
  assert.equal(rereading.total_reads, 2);
  assert.equal(rereading.reading_goal_progress, 2);
  assert.equal(rereading.achievements.find((a: {id: string}) => a.id === 'bookworm').progress, 1);
  assert.deepEqual(rereading.genre_distribution, [{ genre: 'Fiction', count: 1 }]);

  const noPages = await server.request('/api/books', { title: 'No pages', status: 'finished', date_finished: `${year}-04-01` }, headers);
  assert.equal(noPages.status, 201);
  const connection = new Database(join(server.dataDir, 'database.sqlite'));
  try { connection.prepare('UPDATE books SET past_reads=? WHERE id=?').run('{broken', book.id); }
  finally { connection.close(); }
  const corruptResponse = await server.request('/api/stats', undefined, headers);
  assert.equal(corruptResponse.status, 200);
  const corrupt = await corruptResponse.json();
  assert.equal(corrupt.total_finished, 1);
  assert.equal(corrupt.total_reads, 1);
  assert.equal(corrupt.rereads_count, 0);
  assert.deepEqual(corrupt.pages_per_month, []);
  assert.deepEqual(corrupt.books_per_month, [{ month: `${year}-04`, count: 1 }]);
});

// Keep last: it leaves the admin endpoint locked on this server.
test('a locked admin endpoint refuses the correct key too, so guessing gets no answer', async () => {
  for (let i = 0; i < 10; i++) {
    const response = await server.request('/api/admin/create-user', {
      adminKey: 'wrong-key', username: `attacker-${i}`, password: 'test-password',
    }, rotatedIp());
    assert.equal(response.status, 401);
  }
  for (const adminKey of ['wrong-key', server.adminKey]) {
    const locked = await server.request('/api/admin/create-user', {
      adminKey, username: 'another-attacker', password: 'test-password',
    }, rotatedIp());
    assert.equal(locked.status, 429);
  }
});
