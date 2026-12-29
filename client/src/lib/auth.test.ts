import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fetchServerBooks, fetchServerBook, createServerBook, updateServerBook, fetchReadingLog } from './auth';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => null }));

function mockPages(pages: number[], failedPage = -1) {
  const fetch = vi.fn(async (url: string) => {
    const offset = Number(new URL(url, 'http://localhost').searchParams.get('offset'));
    const page = offset / 500;
    if (page === failedPage) return { ok: false, status: 500, json: async () => ({ error: 'Page failed' }) };
    return {
      ok: true, status: 200,
      json: async () => Array.from({ length: pages[page] ?? 0 }, (_, i) => ({ id: offset + i + 1 })),
    };
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

test('fetches three pages through the short final page', async () => {
  const fetch = mockPages([500, 500, 2]);
  const books = await fetchServerBooks();
  expect(books).toHaveLength(1002);
  expect(books[books.length - 1].id).toBe(1002);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/books?limit=500&offset=0',
    '/api/books?limit=500&offset=500',
    '/api/books?limit=500&offset=1000',
  ]);
});

test('rejects the whole fetch when page two fails', async () => {
  const fetch = mockPages([500, 500], 1);
  await expect(fetchServerBooks()).rejects.toThrow('Page failed');
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('an empty first page returns an empty list', async () => {
  const fetch = mockPages([0]);
  await expect(fetchServerBooks()).resolves.toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('an exact page of 500 fetches the next empty page', async () => {
  const fetch = mockPages([500, 0]);
  await expect(fetchServerBooks()).resolves.toHaveLength(500);
  expect(fetch).toHaveBeenCalledTimes(2);
});


test('all book response boundaries normalize old and corrupt fields', async () => {
  const legacy = { id: 1, title: 'Legacy', status: 'reading', tags: '{broken', past_reads: '{}' };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200,
    json: async () => url.includes('?') ? [legacy] : legacy })));
  for (const result of [await fetchServerBook(1), await createServerBook({ title: 'Legacy', status: 'reading' }),
    await updateServerBook(1, {}), ...(await fetchServerBooks())]) {
    expect(result).toMatchObject({ id: 1, format: null, series: null, series_index: null, tags: [], past_reads: [] });
  }
});

test('fetchReadingLog uses the signed-in endpoint and returns its rows', async () => {
  const rows = [{ book_id: 1, from_page: null, to_page: 20, at: '2026-12-29T12:00:00Z' }];
  const fetch = vi.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => rows }));
  vi.stubGlobal('fetch', fetch);
  await expect(fetchReadingLog()).resolves.toEqual(rows);
  expect(fetch.mock.calls[0][0]).toBe('/api/reading-log');
});
