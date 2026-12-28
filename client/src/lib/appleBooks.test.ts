import { afterEach, beforeEach, expect, test, vi } from 'vitest';

let apple: typeof import('./appleBooks');
const fetchMock = vi.fn();
const item = (extra = {}) => ({ trackName: 'Reina roja (Antonia Scott 1)', artistName: 'Juan Gómez-Jurado',
  description: '<p>One &amp; two<br>Three</p>', genreIds: ['9032'],
  artworkUrl100: 'https://is1-ssl.mzstatic.com/image/100x100bb.jpg', trackId: 123, ...extra });
const answer = (results: unknown[]) => ({ ok: true, status: 200, json: async () => ({ results }) });

beforeEach(async () => {
  vi.resetModules(); fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock);
  apple = await import('./appleBooks');
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('requests ebooks in the configured country, parses fields and caches the answer', async () => {
  fetchMock.mockResolvedValue(answer([item()]));
  const books = await apple.searchApple('Reina roja', 'es', 6);
  const url = new URL(String(fetchMock.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe('https://itunes.apple.com/search');
  expect(Object.fromEntries(url.searchParams)).toEqual({ term: 'Reina roja', country: 'es', media: 'ebook', entity: 'ebook', limit: '6' });
  expect(books).toEqual([{ title: 'Reina roja', author: 'Juan Gómez-Jurado', description: 'One & two\nThree',
    genre: 'Mystery', coverUrl: 'https://is1-ssl.mzstatic.com/image/600x600bb.jpg#apple=es/123' }]);
  expect(await apple.searchApple('Reina roja', 'es', 6)).toEqual(books);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test.each(['pack', 'summary', 'summaries', 'analysis', 'study guide', 'box set', 'boxed set', 'graphic novel',
  'resumen', 'análisis', 'guía de lectura', 'guía de estudio', 'estuche', 'novela gráfica'])(
  'filters %s unless requested', async term => {
    fetchMock.mockResolvedValue(answer([item({ trackName: `Reina roja (${term})` })]));
    expect(await apple.searchApple('Reina roja', 'es')).toEqual([]);
    expect(await apple.searchApple(`Reina roja ${term}`, 'es')).toHaveLength(1);
  },
);

test('findApple refuses another author and skips summary variants', async () => {
  fetchMock.mockResolvedValue(answer([item({ artistName: 'Jane Smith' }), item({ trackName: 'Reina roja: resumen' }), item()]));
  expect((await apple.findApple('Reina roja', 'Gómez-Jurado, Juan', 'es'))?.author).toBe('Juan Gómez-Jurado');
  fetchMock.mockResolvedValue(answer([item({ artistName: 'Jane Smith' })]));
  expect(await apple.findApple('Reina roja', 'Another Writer', 'es')).toBeNull();
});

test('a requested graphic novel keeps its identity after removing the parenthesized display suffix', async () => {
  fetchMock.mockResolvedValue(answer([item({ trackName: 'Reina roja (novela gráfica)' })]));
  const [book] = await apple.searchApple('Reina roja novela gráfica', 'es');
  expect(book.title).toBe('Reina roja: novela gráfica');
  const { sameBook } = await import('./bookMatch');
  expect(sameBook(book, { title: 'Reina roja', author: book.author })).toBe(false);
});

test('missing optional values are null and unusable records are dropped', async () => {
  fetchMock.mockResolvedValue(answer([{ trackName: 'Book', artistName: 'Writer' }, { trackName: 'No author' }, null]));
  expect(await apple.searchApple('Book', 'es')).toEqual([{ title: 'Book', author: 'Writer', description: null, genre: null, coverUrl: null }]);
});

test.each([403, 429])('backs off immediately for 60 seconds after HTTP %s', async status => {
  vi.useFakeTimers();
  fetchMock.mockResolvedValueOnce({ ok: false, status }).mockResolvedValue(answer([]));
  await expect(apple.searchApple('first', 'es')).rejects.toThrow();
  await expect(apple.searchApple('second', 'es')).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await apple.searchApple('second', 'es')).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('other failures are retried on the next call', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(answer([]));
  await expect(apple.searchApple('Book', 'es')).rejects.toThrow();
  expect(await apple.searchApple('Book', 'es')).toEqual([]);
});

test.each(['fetch', 'body'])('limits a hanging %s to five seconds and aborts it', async stage => {
  vi.useFakeTimers();
  const pending = new Promise(() => {});
  fetchMock.mockReturnValue(stage === 'fetch' ? pending : Promise.resolve({ ok: true, json: () => pending }));
  const checked = expect(apple.searchApple('Book', 'es')).rejects.toThrow(/timeout/i);
  await vi.advanceTimersByTimeAsync(5000);
  await checked;
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
});

test.each([
  ['10063', 'Science Fiction'], ['10044', 'Fantasy'], ['11002', 'Fantasy'], ['11004', 'Fantasy'],
  ['10048', 'Horror'], ['9032', 'Mystery'], ['9003', 'Romance'], ['9008', 'Biography'],
  ['9015', 'History'], ['10080', 'History'], ['10091', 'Philosophy'], ['10093', 'Poetry'],
  ['9019', 'Science'], ['9025', 'Self-Help'], ['10119', 'Self-Help'], ['9031', 'Fiction'],
  ['10042', 'Fiction'], ['10049', 'Fiction'],
])('maps Apple genre %s', (id, genre) => expect(apple.appleGenre([id])).toBe(genre));

test('genre priority and specific fiction overrides', () => {
  expect(apple.appleGenre(['unknown'])).toBeNull();
  expect(apple.appleGenre(['9003', '10063'])).toBe('Romance');
  expect(apple.appleGenre(['38', '11002', '9020', '10063'])).toBe('Fantasy');
  expect(apple.appleGenre(['10063', '38', '10044', '9031'])).toBe('Science Fiction');
  expect(apple.appleGenre(['9032', '10048'])).toBe('Horror');
  expect(apple.appleGenre(['9031', '10044'])).toBe('Fantasy');
});

test('links only valid Apple artwork fragments', () => {
  expect(apple.appleBooksLink('https://is1.mzstatic.com/a.jpg#apple=es/123')).toBe('https://books.apple.com/es/book/id123');
  for (const url of [null, undefined, '', 'bad', 'https://evil.test/a#apple=es/123',
    'https://mzstatic.com.evil.test/a#apple=es/123', 'https://is1.mzstatic.com/a',
    'https://is1.mzstatic.com/a#apple=es/abc', 'https://is1.mzstatic.com/a#apple=es/123/extra',
    'javascript://is1.mzstatic.com/a#apple=es/123']) expect(apple.appleBooksLink(url)).toBeNull();
});
