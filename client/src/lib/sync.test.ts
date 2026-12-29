import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';

const auth = vi.hoisted(() => ({
  isLoggedIn: vi.fn(() => true), fetchServerBooks: vi.fn(), createServerBook: vi.fn(),
  updateServerBook: vi.fn(), deleteServerBook: vi.fn(),
}));
vi.mock('./auth', () => auth);
import { db } from './db';
import { fullSync, getSyncStatus, syncToServer } from './sync';

const local: Book = { id: 1, title: 'One book', author: 'Author', status: 'reading',
  created_at: '2026-01-01', updated_at: '2026-01-01' };
afterEach(() => vi.unstubAllGlobals());
beforeEach(async () => {
  vi.resetAllMocks();
  auth.isLoggedIn.mockReturnValue(true);
  auth.fetchServerBooks.mockResolvedValue([]);
  auth.createServerBook.mockResolvedValue({ ...local, id: 50 });
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  });
  await db.books.clear();
  await db.books.put(local);
});

test('two concurrent fullSync calls share a promise and create one server book', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  auth.createServerBook.mockImplementation(async () => { await gate; return { ...local, id: 50 }; });
  const first = fullSync();
  const second = fullSync();
  try { await vi.waitFor(() => expect(auth.createServerBook).toHaveBeenCalled()); }
  finally { release(); await Promise.all([first, second]); }
  expect(auth.createServerBook).toHaveBeenCalledTimes(1);
  expect(first).toBe(second);
});

test('a call after completion starts another sync', async () => {
  const first = fullSync();
  await first;
  const before = auth.fetchServerBooks.mock.calls.length;
  const later = fullSync();
  await later;
  expect(later).not.toBe(first);
  expect(auth.fetchServerBooks.mock.calls.length).toBeGreaterThan(before);
  expect(auth.createServerBook).toHaveBeenCalledTimes(1);
});

test('a failed sync releases the guard for retry', async () => {
  await db.books.clear();
  auth.fetchServerBooks.mockRejectedValueOnce(new Error('Offline'));
  await fullSync();
  expect(getSyncStatus().state).toBe('error');
  await fullSync();
  expect(getSyncStatus().state).toBe('idle');
  expect(auth.fetchServerBooks).toHaveBeenCalledTimes(2);
});

test('initial sync preserves edition and progress fields', async () => {
  await db.books.put({ ...local, current_page: 50, pages: 200, isbn: '9780306406157', openlibrary_key: '/works/OL1W' });
  await fullSync();
  expect(auth.createServerBook).toHaveBeenCalledWith(expect.objectContaining({
    current_page: 50, isbn: '9780306406157', openlibrary_key: '/works/OL1W',
  }));
});


test('local-only creates preserve all reading-depth fields', async () => {
  const fields = { format: 'ebook' as const, series: 'Dune', series_index: 1.5, tags: ['fiction'],
    past_reads: [{ date_started: null, date_finished: '2025-01-01', rating: 4 }] };
  await db.books.put({ ...local, ...fields });
  await syncToServer();
  expect(auth.createServerBook).toHaveBeenCalledWith(expect.objectContaining(fields));
  await db.books.update(1, { updated_at: '2099-01-01' });
  auth.updateServerBook.mockResolvedValue({ ...local, ...fields, id: 50, updated_at: '2099-01-01' });
  await syncToServer();
  expect(auth.updateServerBook).not.toHaveBeenCalled();
});


test('a fresh app load never pushes a stale server-mapped book over a re-read', async () => {
  vi.resetModules();
  const { db: freshDb } = await import('./db');
  const { setServerId } = await import('./serverIdMap');
  const { fullSync: freshSync } = await import('./sync');
  const stale = { ...local, status: 'finished' as const, date_finished: '2026-01-01', tags: [], past_reads: [] };
  const current = { ...local, id: 50, status: 'reading' as const, date_finished: null,
    updated_at: '2026-12-14', tags: ['favourite'],
    past_reads: [{ date_started: null, date_finished: '2026-01-01', rating: 5 }] };
  await freshDb.books.put(stale);
  setServerId(1, 50);
  auth.fetchServerBooks.mockResolvedValue([current]);
  auth.updateServerBook.mockImplementation(async (_id, fields) => ({ ...fields, id: 50, updated_at: '2026-12-15' }));
  await freshSync();
  expect(auth.updateServerBook).not.toHaveBeenCalled();
  expect(auth.createServerBook).not.toHaveBeenCalled();
  expect(await freshDb.books.get(1)).toMatchObject({ ...current, id: 1 });
  freshDb.close();
});

test('a server book this device has never seen is stored under its server id, without a sync error', async () => {
  await db.books.clear();
  auth.fetchServerBooks.mockResolvedValue([{ ...local, id: 77, title: 'Added elsewhere' }]);
  await fullSync();
  expect(getSyncStatus()).toMatchObject({ state: 'idle', errorMessage: null });
  expect((await db.books.get(77))?.title).toBe('Added elsewhere');
  await fullSync();
  expect(await db.books.count()).toBe(1);
  expect(auth.createServerBook).not.toHaveBeenCalled();
});
