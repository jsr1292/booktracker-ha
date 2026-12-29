import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';
import { localDateISO } from './utils';

const auth = vi.hoisted(() => ({ loggedIn: false, updateServerBook: vi.fn(), createServerBook: vi.fn(), fetchServerBooks: vi.fn(), deleteServerBook: vi.fn() }));
vi.mock('./auth', () => ({
  isLoggedIn: () => auth.loggedIn,
  updateServerBook: auth.updateServerBook,
  createServerBook: auth.createServerBook,
  fetchServerBooks: auth.fetchServerBooks,
  deleteServerBook: auth.deleteServerBook,
}));

import { addBook, db, deleteBook, updateBook, saveCover, getBook, getBooks, startReread, computeStats } from './db';

beforeEach(async () => {
  auth.loggedIn = false;
  auth.updateServerBook.mockReset();
  auth.createServerBook.mockReset();
  auth.fetchServerBooks.mockReset();
  auth.deleteServerBook.mockReset();
  await db.books.clear();
});

const book = (rating: number | null): Book => ({
  id: 1, title: 'Test book', status: 'finished', rating,
  created_at: '2026-10-30T00:00:00.000Z', updated_at: '2026-10-30T00:00:00.000Z',
});

test('saveCover sends only the cover and stores the server answer', async () => {
  auth.loggedIn = true;
  const original = { ...book(4), cover_url: null, date_finished: null };
  await db.books.put(original);
  auth.updateServerBook.mockResolvedValue({ ...original, cover_url: 'https://example.com/new.jpg' });
  expect(await saveCover(1, 'https://example.com/new.jpg', null)).toMatchObject({ cover_url: 'https://example.com/new.jpg', date_finished: null });
  expect(auth.updateServerBook).toHaveBeenCalledWith(1, { cover_url: 'https://example.com/new.jpg' });
  expect(await db.books.get(1)).toMatchObject({ cover_url: 'https://example.com/new.jpg', date_finished: null });
});

test('saveCover keeps what was saved on the book while the cover was on its way', async () => {
  auth.loggedIn = true;
  const original = { ...book(4), cover_url: null, current_page: 40 };
  await db.books.put(original);
  auth.updateServerBook.mockImplementation(async () => {
    await db.books.update(1, { current_page: 50 });
    return { ...original, cover_url: 'https://example.com/new.jpg' };
  });
  expect(await saveCover(1, 'https://example.com/new.jpg', null)).toMatchObject({ cover_url: 'https://example.com/new.jpg', current_page: 50 });
});

test('a save that is not about the cover never sends one, so it cannot undo a cover found meanwhile', async () => {
  auth.loggedIn = true;
  await db.books.put({ ...book(4), cover_url: 'https://example.com/old.jpg' });
  auth.updateServerBook.mockImplementation(async (id: number, sent: Partial<Book>) => ({ ...book(4), ...sent, id, cover_url: 'https://example.com/found.jpg' }));
  expect((await updateBook(1, { current_page: 50 })).cover_url).toBe('https://example.com/found.jpg');
  expect(JSON.parse(JSON.stringify(auth.updateServerBook.mock.calls[0][1]))).not.toHaveProperty('cover_url');
  await updateBook(1, { cover_url: null });
  expect(auth.updateServerBook.mock.calls[1][1]).toMatchObject({ cover_url: null });
});

test('saveCover skips changed and deleted books and works signed out', async () => {
  await db.books.put({ ...book(4), cover_url: null });
  expect(await saveCover(1, 'https://example.com/new.jpg', 'https://example.com/old.jpg')).toBeNull();
  expect(await saveCover(2, 'https://example.com/new.jpg', null)).toBeNull();
  expect((await saveCover(1, 'https://example.com/new.jpg', null))?.cover_url).toBe('https://example.com/new.jpg');
  expect(auth.updateServerBook).not.toHaveBeenCalled();
  expect((await db.books.get(1))?.updated_at).toBe(book(4).updated_at);
});

test.each([false, true])('rating update semantics, logged in=%s', async (loggedIn) => {
  auth.loggedIn = loggedIn;
  auth.updateServerBook.mockResolvedValue({});
  await db.books.put(book(4));

  expect((await updateBook(1, { title: 'Updated' })).rating).toBe(4);
  expect((await updateBook(1, { rating: null })).rating).toBeNull();
  expect((await updateBook(1, { rating: 8 })).rating).toBe(5);
  expect((await updateBook(1, { rating: 0 })).rating).toBe(1);

  if (loggedIn) {
    expect(auth.updateServerBook).toHaveBeenNthCalledWith(1, 1, expect.objectContaining({ rating: 4 }));
    expect(auth.updateServerBook).toHaveBeenNthCalledWith(2, 1, expect.objectContaining({ rating: null }));
    expect(auth.updateServerBook).toHaveBeenNthCalledWith(3, 1, expect.objectContaining({ rating: 5 }));
    expect(auth.updateServerBook).toHaveBeenNthCalledWith(4, 1, expect.objectContaining({ rating: 1 }));
  } else {
    expect(auth.updateServerBook).not.toHaveBeenCalled();
  }
});

test('progress and edition values are sanitized and clamped on update', async () => {
  await db.books.put({ ...book(null), pages: 100 });
  const updated = await updateBook(1, { current_page: 150, isbn: '0-306-40615-2', openlibrary_key: '/works/OL123W' });
  expect(updated).toMatchObject({ current_page: 100, isbn: '0306406152', openlibrary_key: '/works/OL123W' });
  const cleared = await updateBook(1, { current_page: null, isbn: 'bad', openlibrary_key: '/books/OL1M' });
  expect(cleared).toMatchObject({ current_page: null, isbn: null, openlibrary_key: null });
});

test('new books retain normalized progress and edition fields', async () => {
  auth.loggedIn = true;
  auth.createServerBook.mockImplementation(async fields => ({ ...fields, id: 2, created_at: '', updated_at: '' }));
  const created = await addBook({ title: 'New', status: 'reading', pages: 80, current_page: 90,
    isbn: '0-306-40615-2', openlibrary_key: '/works/OL1W' });
  expect(created).toMatchObject({ current_page: 80, isbn: '0306406152', openlibrary_key: '/works/OL1W' });
  expect(auth.createServerBook).toHaveBeenCalledWith(expect.objectContaining({ current_page: 80, isbn: '0306406152' }));
});

test('new fields are normalized on writes and omitted fields survive updates', async () => {
  await db.books.put({ ...book(4), tags: ['OLD'], past_reads: [] });
  const updated = await updateBook(1, { format: 'ebook', series: '<b>Dune</b>', series_index: 1.5, tags: [' New ', 'NEW'] });
  expect(updated).toMatchObject({ format: 'ebook', series: 'Dune', series_index: 1.5, tags: ['new'], past_reads: [] });
  expect(await updateBook(1, { notes: 'Keep' })).toMatchObject({ tags: ['new'], series: 'Dune' });
  auth.loggedIn = true;
  auth.createServerBook.mockImplementation(async fields => ({ ...fields, id: 2, created_at: '', updated_at: '' }));
  expect(await addBook({ title: 'Added', status: 'reading', tags: [' NEW '], format: 'paper' })).toMatchObject({ tags: ['new'], format: 'paper', past_reads: [] });
});

test('Dexie reads normalize old rows and malformed arrays', async () => {
  await db.books.put(book(null));
  expect(await getBook(1)).toMatchObject({ tags: [], past_reads: [] });
  expect((await getBooks())[0]).toMatchObject({ tags: [], past_reads: [] });
});

test('startReread archives one read and resets the current read in one online update', async () => {
  auth.loggedIn = true;
  const original = { ...book(4), date_started: '2025-01-01', date_finished: '2025-01-05', current_page: 80,
    past_reads: [{ date_started: null, date_finished: '2024-01-01', rating: 2 }] };
  await db.books.put(original);
  auth.updateServerBook.mockImplementation(async (_id, data) => ({ ...original, ...data }));
  const updated = await startReread(1);
  expect(updated).toMatchObject({ status: 'reading', date_started: localDateISO(), date_finished: null, rating: null, current_page: null,
    past_reads: [...original.past_reads, { date_started: '2025-01-01', date_finished: '2025-01-05', rating: 4 }] });
  expect(auth.updateServerBook).toHaveBeenCalledTimes(1);
  await expect(startReread(1)).rejects.toThrow(/finished/);
});

test('startReread refuses undated reads, overflow, and failed online writes without changing cache', async () => {
  await db.books.put(book(4));
  await expect(startReread(1)).rejects.toThrow(/date/);
  const original = { ...book(4), date_finished: '2025-01-01' };
  await db.books.put({ ...original, past_reads: Array(100).fill({ date_started: null, date_finished: '2024-01-01', rating: null }) });
  await expect(startReread(1)).rejects.toThrow(/100/);
  expect((await db.books.get(1))?.past_reads).toHaveLength(100);
  await db.books.put(original);
  auth.loggedIn = true;
  auth.updateServerBook.mockRejectedValue(new Error('Offline'));
  await expect(startReread(1)).rejects.toThrow('Offline');
  expect(await db.books.get(1)).toMatchObject(original);
});

test('offline stats use the A2 fixture and update after a re-read', async () => {
  const year = new Date().getFullYear();
  await db.books.put({ ...book(5), pages: 120, genre: 'Fiction', date_started: `${year}-03-01`, date_finished: `${year}-03-03`,
    past_reads: [{ date_started: null, date_finished: `${year}-01-02`, rating: 1 },
      { date_started: `${year}-02-02`, date_finished: `${year}-02-02`, rating: 2 }] });
  const stats = await computeStats();
  expect(stats).toMatchObject({ total_finished: 1, total_reads: 3, rereads_count: 2, reading_goal_progress: 3,
    books_per_month: [1, 2, 3].map(month => ({ month: `${year}-0${month}`, count: 1 })),
    pages_per_month: [1, 2, 3].map(month => ({ month: `${year}-0${month}`, total: 120 })) });
  expect(stats.achievements.find(a => a.id === 'bookworm')?.progress).toBe(1);
  await startReread(1);
  expect(await computeStats()).toMatchObject({ total_finished: 1, total_reads: 3, rereads_count: 3, reading_goal_progress: 3 });
});


test('Dexie version 3 upgrades old rows with array defaults and a tags index', async () => {
  db.close();
  await Dexie.delete('BookTrackerDB');
  const legacy = new Dexie('BookTrackerDB');
  legacy.version(2).stores({ books: 'id, title, author, status, rating, pages, genre, language, date_started, date_finished, created_at' });
  await legacy.table('books').put(book(null));
  legacy.close();
  await db.open();
  expect(db.verno).toBe(3);
  expect(await db.books.get(1)).toMatchObject({ tags: [], past_reads: [] });
  expect(db.books.schema.idxByName.tags.multi).toBe(true);
});

test('undefined new fields are omitted updates and server results replace submitted values', async () => {
  await db.books.put({ ...book(4), format: 'ebook', tags: ['keep'], series: 'Dune' });
  expect(await updateBook(1, { tags: undefined, format: undefined, series: undefined })).toMatchObject({ format: 'ebook', tags: ['keep'], series: 'Dune' });
  auth.loggedIn = true;
  auth.updateServerBook.mockResolvedValue({ ...book(4), format: 'audio', tags: ['canonical'], past_reads: [] });
  expect(await updateBook(1, { tags: ['submitted'] })).toMatchObject({ format: 'audio', tags: ['canonical'] });
  expect(await db.books.get(1)).toMatchObject({ format: 'audio', tags: ['canonical'] });
});

test('startReread refuses invalid current date order without dropping the completed read', async () => {
  const original = { ...book(4), date_started: '2025-02-01', date_finished: '2025-01-01' };
  await db.books.put(original);
  await expect(startReread(1)).rejects.toThrow(/date_started/);
  expect(await db.books.get(1)).toMatchObject(original);
});


test('startReread starts on the local calendar day near midnight in Madrid', async () => {
  vi.stubEnv('TZ', 'Europe/Madrid');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T23:30:00Z'));
  try {
    await db.books.put({ ...book(4), date_finished: '2025-01-05' });
    expect((await startReread(1)).date_started).toBe('2026-12-14');
  } finally { vi.useRealTimers(); vi.unstubAllEnvs(); }
});

test('a refresh already on its way when a save lands never brings the old values back', async () => {
  auth.loggedIn = true;
  const row = (id: number, current_page: number) => ({ ...book(null), id, title: `Book ${id}`, status: 'reading', pages: 200, current_page });
  await db.books.bulkPut([row(1, 148), row(2, 5)] as Book[]);
  let answer = (_rows: unknown) => {};
  auth.fetchServerBooks.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
  auth.updateServerBook.mockResolvedValue({});
  auth.createServerBook.mockImplementation(async fields => ({ ...fields, id: 3, created_at: '', updated_at: '' }));

  const refresh = getBooks();
  await vi.waitFor(() => expect(auth.fetchServerBooks).toHaveBeenCalledOnce());
  await updateBook(1, { current_page: 160 });
  await deleteBook(2);
  await addBook({ title: 'New', status: 'planned' });
  auth.fetchServerBooks.mockResolvedValue([row(1, 160), { ...row(3, 1), title: 'New' }]);
  answer([row(1, 148), row(2, 5)]);

  expect((await refresh).map(b => [b.id, b.current_page])).toEqual([[1, 160], [3, 1]]);
  expect(auth.fetchServerBooks).toHaveBeenCalledTimes(2);
  expect((await getBook(1))?.current_page).toBe(160);
});
