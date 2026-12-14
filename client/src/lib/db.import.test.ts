import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';

const auth = vi.hoisted(() => ({
  loggedIn: true, fetchServerBooks: vi.fn(), createServerBook: vi.fn(), updateServerBook: vi.fn(),
}));
vi.mock('./auth', () => ({ ...auth, isLoggedIn: () => auth.loggedIn }));
import { db, importBooks, exportBooks } from './db';

const file = (value: unknown) => ({ text: async () => JSON.stringify(value) }) as File;
const book = (fields: Partial<Book> = {}): Book => ({
  id: 20, title: 'Dune', author: 'Frank Herbert', status: 'reading',
  created_at: '2026-01-01', updated_at: '2026-01-01', ...fields,
});
beforeEach(async () => {
  vi.resetAllMocks();
  auth.loggedIn = true;
  auth.fetchServerBooks.mockResolvedValue([]);
  auth.createServerBook.mockImplementation(async fields => book({ ...fields, id: 99 }));
  auth.updateServerBook.mockImplementation(async (id, fields) => book({ ...fields, id }));
  await db.books.clear();
});

test('logged in import creates on server without file identity or ownership', async () => {
  const result = await importBooks(file([{ ...book({ id: 123 }), user_id: 456 }]));
  expect(auth.createServerBook).toHaveBeenCalledOnce();
  const sent = auth.createServerBook.mock.calls[0][0];
  expect(sent).toMatchObject({ title: 'Dune', author: 'Frank Herbert' });
  expect(sent).not.toHaveProperty('id');
  expect(sent).not.toHaveProperty('user_id');
  expect(sent).not.toHaveProperty('created_at');
  expect(result).toEqual({ imported: 1, skipped: 0, failed: 0 });
  expect(auth.fetchServerBooks).toHaveBeenCalledOnce();
});

test('import carries validated edition and clamped progress to the server', async () => {
  await importBooks(file([book({ pages: 200, current_page: 250, isbn: '0-306-40615-2', openlibrary_key: '/works/OL1W' })]));
  expect(auth.createServerBook).toHaveBeenCalledWith(expect.objectContaining({
    current_page: 200, isbn: '0306406152', openlibrary_key: '/works/OL1W',
  }));
});

test('case-insensitive trimmed match fills only empty server fields', async () => {
  auth.fetchServerBooks.mockResolvedValue([book({ pages: null, notes: '', rating: 5 })]);
  const result = await importBooks(file([book({ id: 999, title: ' DUNE ', author: ' frank herbert ',
    pages: 400, notes: 'Imported notes', rating: 1, status: 'finished' })]));
  expect(auth.createServerBook).not.toHaveBeenCalled();
  expect(auth.updateServerBook).toHaveBeenCalledExactlyOnceWith(20, { pages: 400, notes: 'Imported notes' });
  expect(result).toEqual({ imported: 1, skipped: 0, failed: 0 });
});

test('failed create is counted and remaining books continue', async () => {
  auth.createServerBook.mockRejectedValueOnce(new Error('Server unavailable'));
  const result = await importBooks(file([book(), book({ title: 'Next book' })]));
  expect(auth.createServerBook).toHaveBeenCalledTimes(2);
  expect(result).toEqual({ imported: 1, skipped: 0, failed: 1 });
});

test('missing, blank and invalid title rows are skipped', async () => {
  expect(await importBooks(file([{}, { title: ' ' }, { title: '<b></b>' }, null, { title: 42 }]))).
    toEqual({ imported: 0, skipped: 5, failed: 0 });
  expect(auth.createServerBook).not.toHaveBeenCalled();
});

test('bad JSON rejects with a readable message', async () => {
  await expect(importBooks({ text: async () => 'broken JSON' } as File)).rejects.toThrow('Invalid file: could not parse JSON');
});

test('non-array JSON rejects clearly', async () => {
  await expect(importBooks(file({ books: [] }))).rejects.toThrow('Invalid file: expected an array of books');
});

test('duplicate entries in one file reuse the newly created server book', async () => {
  await importBooks(file([book(), book({ notes: 'More notes' })]));
  expect(auth.fetchServerBooks).toHaveBeenCalledOnce();
  expect(auth.createServerBook).toHaveBeenCalledOnce();
  expect(auth.updateServerBook).toHaveBeenCalledExactlyOnceWith(99, { notes: 'More notes' });
});

test('offline import keeps local IDs and only fills empty fields', async () => {
  auth.loggedIn = false;
  await db.books.put(book({ pages: 400 }));
  expect(await importBooks(file([book({ pages: 100, notes: 'Notes' }), book({ id: 21, title: 'Other' })]))).
    toEqual({ imported: 2, skipped: 0, failed: 0 });
  expect(await db.books.get(20)).toMatchObject({ pages: 400, notes: 'Notes' });
  expect(await db.books.get(21)).toMatchObject({ title: 'Other' });
  expect(auth.fetchServerBooks).not.toHaveBeenCalled();
  expect(auth.createServerBook).not.toHaveBeenCalled();
});

test('offline import preserves existing export metadata', async () => {
  auth.loggedIn = false;
  await importBooks(file([book({ openlibrary_key: '/works/OL1W' })]));
  expect(await db.books.get(20)).toMatchObject({ openlibrary_key: '/works/OL1W', created_at: '2026-01-01' });
});

test.each([false, true])('import unions tags and history, preserves nonempty scalars, loggedIn=%s', async loggedIn => {
  auth.loggedIn = loggedIn;
  const first = { date_started: null, date_finished: '2025-01-01', rating: 4 };
  const second = { date_started: '2025-02-01', date_finished: '2025-02-02', rating: 3 };
  const existing = book({ tags: ['old'], past_reads: [first], format: 'paper', series: null, series_index: 0 });
  auth.fetchServerBooks.mockResolvedValue([existing]);
  await db.books.put(existing);
  expect(await importBooks(file([book({ tags: [' OLD ', 'NEW'], past_reads: [first, second], format: 'audio', series: '<b>Dune</b>', series_index: 2 })]))).toEqual({ imported: 1, skipped: 0, failed: 0 });
  const expected = { tags: ['old', 'new'], past_reads: [first, second], series: 'Dune' };
  if (loggedIn) expect(auth.updateServerBook).toHaveBeenCalledExactlyOnceWith(20, expected);
  else expect(await db.books.get(20)).toMatchObject({ ...expected, format: 'paper', series_index: 0 });
});

test('offline import validates new fields and accepts old exports', async () => {
  auth.loggedIn = false;
  await importBooks(file([book({ format: 'bad', series_index: 1000, tags: [' MIXED '], past_reads: 'broken' } as unknown as Partial<Book>), book({ id: 21, title: 'Old export' })]));
  expect(await db.books.get(20)).toMatchObject({ format: null, series_index: null, tags: ['mixed'], past_reads: [] });
  expect(await db.books.get(21)).toMatchObject({ tags: [], past_reads: [] });
});

test('import refuses a merged history over 100 without losing stored reads', async () => {
  auth.loggedIn = false;
  const past_reads = Array.from({ length: 100 }, (_, i) => ({ date_started: null,
    date_finished: new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10), rating: null }));
  await db.books.put(book({ past_reads }));
  expect(await importBooks(file([book({ past_reads: [{ date_started: null, date_finished: '2026-01-01', rating: 3 }] })]))).toEqual({ imported: 0, skipped: 0, failed: 1 });
  expect((await db.books.get(20))?.past_reads).toEqual(past_reads);
});

test.each([false, true])('export refreshes server cache, falls back offline and round-trips, offline=%s', async offline => {
  const exported = book({ format: 'audio', series: 'Dune', series_index: 1.5, tags: ['sci-fi'],
    past_reads: [{ date_started: null, date_finished: '2025-01-01', rating: 4 }] });
  if (offline) { await db.books.put(exported); auth.fetchServerBooks.mockRejectedValue(new Error('Offline')); }
  else auth.fetchServerBooks.mockResolvedValue([exported]);
  let captured: Blob | undefined;
  vi.stubGlobal('URL', { createObjectURL: (blob: Blob) => { captured = blob; return 'blob:export'; }, revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    await exportBooks();
    expect(auth.fetchServerBooks).toHaveBeenCalledOnce();
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject;
      reader.readAsText(captured!);
    });
    expect(JSON.parse(text)).toEqual([exported]);
    auth.loggedIn = false;
    await db.books.clear();
    expect(await importBooks({ text: async () => text } as File)).toEqual({ imported: 1, skipped: 0, failed: 0 });
    expect(await db.books.get(20)).toMatchObject(exported);
  } finally { click.mockRestore(); vi.unstubAllGlobals(); }
});


test.each([false, true])('import does not archive a duplicate of the current finished read, loggedIn=%s', async loggedIn => {
  auth.loggedIn = loggedIn;
  const current = { date_started: '2025-01-01', date_finished: '2025-01-10', rating: 4 };
  const earlier = { date_started: null, date_finished: '2024-01-01', rating: 3 };
  const existing = book({ status: 'finished', ...current, past_reads: [] });
  auth.fetchServerBooks.mockResolvedValue([existing]);
  await db.books.put(existing);
  await importBooks(file([book({ past_reads: [earlier, current] })]));
  if (loggedIn) expect(auth.updateServerBook).toHaveBeenCalledExactlyOnceWith(20, { past_reads: [earlier] });
  else expect((await db.books.get(20))?.past_reads).toEqual([earlier]);
});

test.each([false, true])('an imported current read is not also kept in history, loggedIn=%s', async loggedIn => {
  auth.loggedIn = loggedIn;
  const current = { date_started: null, date_finished: '2025-01-10', rating: 4 };
  const existing = book({ status: 'finished', past_reads: [current] });
  auth.fetchServerBooks.mockResolvedValue([existing]);
  await db.books.put(existing);
  await importBooks(file([book({ status: 'finished', ...current })]));
  const expected = { date_finished: current.date_finished, rating: 4, past_reads: [] };
  if (loggedIn) expect(auth.updateServerBook).toHaveBeenCalledExactlyOnceWith(20, expected);
  else expect(await db.books.get(20)).toMatchObject(expected);
});
