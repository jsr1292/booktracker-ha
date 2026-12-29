import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { logProgress, type BookRow } from '../src/shared/readingLog.js';

const now = new Date('2026-12-29T12:00:00Z');
const book = (overrides: Partial<BookRow> = {}): BookRow => ({
  id: 1, user_id: 7, status: 'reading', current_page: 10, pages: 100,
  date_finished: null, ...overrides,
});

function fixture() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE reading_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, book_id INTEGER NOT NULL,
    from_page INTEGER, to_page INTEGER NOT NULL, at TEXT NOT NULL, last_at TEXT NOT NULL
  )`);
  const rows = () => db.prepare('SELECT user_id, book_id, from_page, to_page, at, last_at FROM reading_log ORDER BY id').all();
  return { db, rows };
}

test('progress extends one session, then starts another after 30 minutes', () => {
  const { db, rows } = fixture();
  try {
    logProgress(db, book(), book({ current_page: 30 }), now);
    assert.deepEqual(rows(), [{ user_id: 7, book_id: 1, from_page: 10, to_page: 30,
      at: '2026-12-29 12:00:00', last_at: '2026-12-29 12:00:00' }]);
    logProgress(db, book({ current_page: 30 }), book({ current_page: 45 }), new Date('2026-12-29T12:10:00Z'));
    assert.equal(rows().length, 1);
    assert.deepEqual(rows()[0], { user_id: 7, book_id: 1, from_page: 10, to_page: 45,
      at: '2026-12-29 12:00:00', last_at: '2026-12-29 12:10:00' });
    logProgress(db, book({ current_page: 45 }), book({ current_page: 50 }), new Date('2026-12-29T12:41:00Z'));
    assert.equal(rows().length, 2);
    assert.deepEqual(rows()[1], { user_id: 7, book_id: 1, from_page: 45, to_page: 50,
      at: '2026-12-29 12:41:00', last_at: '2026-12-29 12:41:00' });
  } finally { db.close(); }
});

test('undo within a session removes its row and first known page has null origin', () => {
  const { db, rows } = fixture();
  try {
    logProgress(db, book(), book({ current_page: 30 }), now);
    logProgress(db, book({ current_page: 30 }), book(), new Date('2026-12-29T12:05:00Z'));
    assert.deepEqual(rows(), []);
    logProgress(db, book({ current_page: null }), book({ current_page: 25 }), now);
    assert.equal((rows()[0] as { from_page: number | null }).from_page, null);
    logProgress(db, book({ current_page: 25 }), book({ current_page: null }), new Date('2026-12-29T12:06:00Z'));
    assert.deepEqual(rows(), []);
  } finally { db.close(); }
});

test('finishing today counts remaining pages; an old finish date does not; undo restores the row', () => {
  const { db, rows } = fixture();
  try {
    const finished = book({ status: 'finished', date_finished: '2026-12-29' });
    logProgress(db, book({ current_page: 30 }), finished, now);
    assert.equal((rows()[0] as { to_page: number }).to_page, 100);
    logProgress(db, finished, book({ current_page: 30 }), new Date('2026-12-29T12:05:00Z'));
    assert.deepEqual(rows(), []);
    logProgress(db, book({ current_page: 30 }), book({ status: 'finished', date_finished: '2026-11-01' }), now);
    assert.deepEqual(rows(), []);
    logProgress(db, book({ current_page: 30 }), book({ status: 'finished', date_finished: '2026-12-28' }), now);
    assert.equal(rows().length, 1);
  } finally { db.close(); }
});

test('notes, planned books, and starting a re-read do not add progress', () => {
  const { db, rows } = fixture();
  try {
    logProgress(db, book(), book(), now);
    logProgress(db, book({ status: 'planned', current_page: null }), book({ status: 'planned', current_page: 20 }), now);
    logProgress(db, book({ status: 'finished', date_finished: '2026-11-01', current_page: null }),
      book({ current_page: null }), now);
    logProgress(db, book({ status: 'finished', date_finished: '2026-12-29', current_page: 100, past_reads: '[]' }),
      book({ current_page: null, past_reads: '[{"date_finished":"2026-12-29"}]' }), now);
    assert.deepEqual(rows(), []);
  } finally { db.close(); }
});

const at = (time: string) => new Date(`2026-12-29T${time}:00Z`);
const moves = (rows: unknown[]) => (rows as { from_page: number | null; to_page: number }[]).map(r => [r.from_page, r.to_page]);

test('progress dragged to nothing and undone leaves no trace, however old the last session is', () => {
  const { db, rows } = fixture();
  try {
    const cleared = book({ current_page: null });
    logProgress(db, book({ current_page: 80 }), cleared, at('12:00'));
    assert.deepEqual(moves(rows()), [[80, 0]]);
    logProgress(db, cleared, book({ current_page: 80 }), at('12:01'));
    assert.deepEqual(rows(), []);
    logProgress(db, cleared, book({ current_page: 25 }), at('13:00'));
    logProgress(db, book({ current_page: 25 }), cleared, at('13:01'));
    assert.deepEqual(rows(), [], 'undoing the first page');
  } finally { db.close(); }
});

test('clearing progress and typing the right page is one correction', () => {
  const { db, rows } = fixture();
  try {
    logProgress(db, book({ current_page: 80 }), book({ current_page: null }), at('12:00'));
    logProgress(db, book({ current_page: null }), book({ current_page: 60 }), at('12:05'));
    assert.deepEqual(moves(rows()), [[80, 60]]);
  } finally { db.close(); }
});

test('clearing progress and setting it again hours or days later is one correction too', () => {
  const { db, rows } = fixture();
  try {
    const cleared = book({ current_page: null });
    logProgress(db, book({ current_page: 170 }), book({ current_page: 190 }), at('08:00'));
    logProgress(db, book({ current_page: 190 }), cleared, at('12:00'));
    logProgress(db, cleared, book({ current_page: 195 }), at('12:40'));
    assert.deepEqual(moves(rows()), [[170, 190], [190, 195]]);
    assert.equal((rows()[1] as { at: string }).at, '2026-12-29 12:40:00', 'counts when it was set again');
    logProgress(db, book({ current_page: 195 }), cleared, at('14:00'));
    logProgress(db, cleared, book({ current_page: 195 }), new Date('2026-12-31T09:00:00Z'));
    assert.deepEqual(moves(rows()), [[170, 190], [190, 195]], 'back to the same page: nothing happened');
  } finally { db.close(); }
});

test('a finish with an old date, and undoing it, log nothing', () => {
  const { db, rows } = fixture();
  try {
    const old = book({ status: 'finished', date_finished: '2026-11-01', current_page: 30 });
    logProgress(db, book({ current_page: null }), book({ current_page: 30 }), at('12:00'));
    logProgress(db, book({ current_page: 30 }), old, at('12:01'));
    logProgress(db, old, book({ current_page: 30 }), at('12:02'));
    assert.deepEqual(moves(rows()), [[null, 30]]);
  } finally { db.close(); }
});

test('a finish without a page is taken back by its undo, but kept when the book is read again', () => {
  const { db, rows } = fixture();
  try {
    const finished = book({ status: 'finished', date_finished: '2026-12-29', current_page: null, past_reads: '[]' });
    const reading = book({ current_page: null, past_reads: '[]' });
    logProgress(db, reading, finished, at('12:00'));
    logProgress(db, finished, book({ current_page: null, past_reads: '[{"date_finished":"2026-12-29"}]' }), at('12:01'));
    assert.deepEqual(moves(rows()), [[null, 100]]);
    logProgress(db, finished, reading, at('12:02'));
    assert.deepEqual(rows(), []);
  } finally { db.close(); }
});

test('a finish taken back hours later is taken off again', () => {
  const { db, rows } = fixture();
  try {
    const finished = book({ status: 'finished', date_finished: '2026-12-29', current_page: 30 });
    logProgress(db, book({ current_page: 30 }), finished, at('08:00'));
    logProgress(db, finished, book({ current_page: 30 }), at('12:00'));
    assert.deepEqual(moves(rows()), [[30, 100], [100, 30]]);
  } finally { db.close(); }
});

test('setting a book aside and picking it up again logs nothing', () => {
  const { db, rows } = fixture();
  try {
    for (const status of ['planned', 'abandoned']) {
      logProgress(db, book({ current_page: 30 }), book({ status, current_page: 30 }), at('12:00'));
      logProgress(db, book({ status, current_page: 30 }), book({ current_page: 30 }), at('15:00'));
    }
    logProgress(db, book({ current_page: 30 }), book({ status: 'planned', current_page: null }), at('16:00'));
    assert.deepEqual(rows(), []);
  } finally { db.close(); }
});
