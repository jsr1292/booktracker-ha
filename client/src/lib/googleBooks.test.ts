import { afterEach, beforeEach, expect, test, vi } from 'vitest';

let google: typeof import('./googleBooks');
let auth: typeof import('./auth');
const fetchMock = vi.fn();
const raw = { title: 'Reina roja', author: 'Juan Gómez-Jurado', pages: 500, description: 'Description',
  language: 'es', categories: ['Fiction', 'Fantasy', 'Fantasy fiction'], coverUrl: null, isbn: '9780306406157' };
const answer = (value: unknown) => ({ ok: true, status: 200, json: async () => value });
beforeEach(async () => {
  vi.resetModules(); fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock);
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  google = await import('./googleBooks'); auth = await import('./auth');
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('the three auth calls use the planned routes and bearer token', async () => {
  localStorage.setItem('booktracker_token', 'test-token');
  fetchMock.mockResolvedValueOnce(answer({ google: true, country: 'es' }))
    .mockResolvedValueOnce(answer({ book: raw })).mockResolvedValueOnce(answer({ books: [raw] }));
  expect(await auth.fetchLookupConfig()).toEqual({ google: true, country: 'es' });
  expect(await auth.fetchGoogleIsbn('0306406152')).toEqual({ book: raw });
  expect(await auth.fetchGoogleSearch('Title & Author')).toEqual({ books: [raw] });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    '/api/lookup/config', '/api/lookup/google/isbn/0306406152', '/api/lookup/google/search?q=Title%20%26%20Author',
  ]);
  for (const [, options] of fetchMock.mock.calls) expect(options.headers.Authorization).toBe('Bearer test-token');
});

test('loads config once per session, including concurrent callers', async () => {
  fetchMock.mockResolvedValue(answer({ google: true, country: 'gb' }));
  expect(await Promise.all([google.getSourceConfig(), google.getSourceConfig()]))
    .toEqual([{ google: true, country: 'gb' }, { google: true, country: 'gb' }]);
  expect(await google.getSourceConfig()).toEqual({ google: true, country: 'gb' });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('config failure defaults to no Google and Spain, then retries', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer({ google: true, country: 'us' }));
  expect(await google.getSourceConfig()).toEqual({ google: false, country: 'es' });
  expect(await google.getSourceConfig()).toEqual({ google: true, country: 'us' });
});

test('config timeout is bounded and not cached', async () => {
  vi.useFakeTimers(); fetchMock.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(answer({ google: true, country: 'es' }));
  const pending = google.getSourceConfig();
  await vi.advanceTimersByTimeAsync(5000);
  expect(await pending).toEqual({ google: false, country: 'es' });
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  expect(await google.getSourceConfig()).toEqual({ google: true, country: 'es' });
});

test('converts Google categories and language to form values', async () => {
  fetchMock.mockResolvedValue(answer({ book: raw }));
  expect(await google.lookupGoogleIsbn('0306406152')).toEqual({ source: 'google', key: null, ...raw,
    categories: undefined, genre: 'Fantasy', language: 'Spanish', series: null, seriesIndex: null });
});

test.each([['en', 'English'], ['ca', 'Catalan'], ['eu', 'Basque'], ['gl', 'Galician'], ['zh', 'Chinese'],
  ['cs', 'Other'], [null, null]])('maps language %s', async (language, expected) => {
  fetchMock.mockResolvedValue(answer({ books: [{ ...raw, language }] }));
  expect((await google.searchGoogle('Reina roja'))[0].language).toBe(expected);
});

test('null and empty Google answers remain misses', async () => {
  fetchMock.mockResolvedValueOnce(answer({ book: null })).mockResolvedValueOnce(answer({ books: [] }));
  expect(await google.lookupGoogleIsbn('0306406152')).toBeNull();
  expect(await google.searchGoogle('unknown')).toEqual([]);
});

test('Google HTTP errors reject for the orchestrator to handle', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 502, json: async () => ({ error: 'Google Books did not answer' }) });
  await expect(google.searchGoogle('Reina roja')).rejects.toThrow('Google Books did not answer');
});

test('Google body reading is bounded to five seconds', async () => {
  vi.useFakeTimers(); fetchMock.mockResolvedValue({ ok: true, status: 200, json: () => new Promise(() => {}) });
  const checked = expect(google.lookupGoogleIsbn('0306406152')).rejects.toThrow(/timeout/i);
  await vi.advanceTimersByTimeAsync(5000); await checked;
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
});
