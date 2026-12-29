import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BookResult } from '../api/bookLookup';
import * as auth from './auth';
import * as apple from './appleBooks';
import * as bne from './bne';
import * as ol from './openLibrary';

vi.mock('./auth', () => ({ fetchLookupConfig: vi.fn(), fetchGoogleIsbn: vi.fn(), fetchGoogleSearch: vi.fn() }));
vi.mock('./appleBooks', () => ({ searchApple: vi.fn(), findApple: vi.fn() }));
vi.mock('./bne', () => ({ lookupBne: vi.fn() }));
vi.mock('./openLibrary', async importOriginal => ({ ...await importOriginal<typeof import('./openLibrary')>(),
  lookupIsbn: vi.fn(), searchOpenLibrary: vi.fn(), findOpenLibraryWorks: vi.fn(), fetchWorkDetails: vi.fn() }));

let sources: typeof import('./bookSources');
const identity = { title: 'Reina roja', author: 'Juan Gómez-Jurado' };
const googleBook = { ...identity, pages: 501, language: 'es', description: 'Google description',
  categories: ['History'], coverUrl: 'https://google.test/cover', isbn: '9780306406157' };
const olBook = { ...identity, workKey: '/works/OL1W', pages: 402, language: 'English',
  description: 'OL description', genre: 'Fiction', coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg', series: 'Antonia Scott', seriesIndex: 1 };
const appleBook = { ...identity, description: 'Apple description', genre: 'Mystery', coverUrl: 'https://is1.mzstatic.com/600x600bb.jpg#apple=es/123' };
const bneBook = { ...identity, pages: 603, language: 'French' };
const pick = (extra: Partial<BookResult> = {}): BookResult => ({ ...identity, source: 'apple', key: null,
  pages: null, language: null, genre: null, description: null, coverUrl: null, isbn: null, ...extra });
const olSearchBook = () => ({ ...olBook, key: olBook.workKey, rating: null, year: null });

beforeEach(async () => {
  vi.resetModules(); vi.resetAllMocks(); vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network request'); }));
  sources = await import('./bookSources');
  vi.mocked(auth.fetchLookupConfig).mockResolvedValue({ google: true, country: 'es' });
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: googleBook });
  vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [googleBook] });
  vi.mocked(ol.lookupIsbn).mockResolvedValue(olBook);
  vi.mocked(ol.searchOpenLibrary).mockResolvedValue([olSearchBook()]);
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([olSearchBook()]);
  vi.mocked(ol.fetchWorkDetails).mockResolvedValue({ description: olBook.description, genre: olBook.genre, series: olBook.series, seriesIndex: 1 });
  vi.mocked(apple.findApple).mockResolvedValue(appleBook);
  vi.mocked(apple.searchApple).mockResolvedValue([appleBook]);
  vi.mocked(bne.lookupBne).mockResolvedValue(bneBook);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('publishes the specified field orders', () => {
  expect(sources.ORDER).toEqual({ scan: ['google', 'openLibrary', 'bne'], pages: ['google', 'openLibrary', 'bne'],
    language: ['google', 'openLibrary', 'bne'], cover: ['openLibrary', 'apple', 'google'],
    description: ['apple', 'google', 'openLibrary'], genre: ['apple', 'openLibrary', 'google'], search: ['apple', 'google', 'openLibrary'] });
});

test('findCover checks Open Library, Apple, then Google and keeps Apple links', async () => {
  const seen: string[] = [];
  const check = vi.fn(async (url: string) => { seen.push(url); return url === appleBook.coverUrl ? 'ok' as const : 'broken' as const; });
  expect(await sources.findCover({ ...identity, isbn: '9780306406157' }, { check })).toEqual({ url: appleBook.coverUrl });
  expect(seen).toEqual([olBook.coverUrl, appleBook.coverUrl]);
  expect(auth.fetchGoogleSearch).not.toHaveBeenCalled();
  expect(apple.findApple).toHaveBeenCalledWith(identity.title, identity.author, 'es');
});

test('findCover prefers an ISBN edition and skips repeated and current addresses', async () => {
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([{ ...olSearchBook(), coverUrl: olBook.coverUrl }, { ...olSearchBook(), coverUrl: 'https://covers.openlibrary.org/b/id/2-M.jpg' }]);
  const check = vi.fn().mockResolvedValue('broken');
  await sources.findCover({ ...identity, isbn: '9780306406157', cover_url: olBook.coverUrl }, { check });
  expect(check).toHaveBeenCalledWith('https://covers.openlibrary.org/b/id/2-M.jpg');
  expect(check).not.toHaveBeenCalledWith(olBook.coverUrl);
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, coverUrl: 'https://covers.openlibrary.org/b/id/3-M.jpg' });
  check.mockResolvedValue('ok');
  expect(await sources.findCover({ ...identity, isbn: '9780306406157' }, { check })).toEqual({ url: 'https://covers.openlibrary.org/b/id/3-M.jpg' });
});

test('findCover refuses wrong matches and searches ISBN only without an author', async () => {
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, title: 'Other', author: 'Jane Smith' });
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([{ ...olSearchBook(), author: 'Jane Smith' }]);
  vi.mocked(apple.findApple).mockResolvedValue(null);
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: null });
  vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [] });
  const check = vi.fn().mockResolvedValue('ok');
  expect(await sources.findCover({ ...identity, isbn: '9780306406157' }, { check })).toBe('none');
  expect(check).not.toHaveBeenCalled();
  await sources.findCover({ title: identity.title, isbn: '9780306406157' }, { check });
  expect(ol.findOpenLibraryWorks).toHaveBeenCalledTimes(1);
  expect(apple.findApple).toHaveBeenCalledTimes(1);
  expect(auth.fetchGoogleSearch).toHaveBeenCalledTimes(1);
});

test('findCover distinguishes unanswered sources and skips Google without a key', async () => {
  vi.mocked(auth.fetchLookupConfig).mockResolvedValue({ google: false, country: 'es' });
  vi.mocked(ol.findOpenLibraryWorks).mockRejectedValue(new Error('offline'));
  vi.mocked(apple.findApple).mockResolvedValue(null);
  const check = vi.fn().mockResolvedValue('ok');
  expect(await sources.findCover(identity, { check })).toBe('unanswered');
  expect(auth.fetchGoogleSearch).not.toHaveBeenCalled();
  vi.mocked(apple.findApple).mockResolvedValue(appleBook);
  expect(await sources.findCover(identity, { check })).toEqual({ url: appleBook.coverUrl });
});

test('findCover reaches Google after empty earlier sources and treats an uncertain image as unanswered', async () => {
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([]);
  vi.mocked(apple.findApple).mockResolvedValue(null);
  const check = vi.fn().mockResolvedValue('ok');
  expect(await sources.findCover(identity, { check })).toEqual({ url: googleBook.coverUrl });
  expect(check).toHaveBeenCalledWith(googleBook.coverUrl);
  check.mockResolvedValue('unknown');
  expect(await sources.findCover(identity, { check })).toBe('unanswered');
});

test('findCover accepts an ISBN cover without an author but never searches by title', async () => {
  const check = vi.fn().mockResolvedValue('ok');
  expect(await sources.findCover({ title: identity.title, isbn: '9780306406157' }, { check })).toEqual({ url: olBook.coverUrl });
  expect(ol.findOpenLibraryWorks).not.toHaveBeenCalled();
  expect(apple.findApple).not.toHaveBeenCalled();
  expect(auth.fetchGoogleSearch).not.toHaveBeenCalled();
});

test('scan merges fields by ORDER and takes the key and series from Open Library', async () => {
  const book = await sources.lookupByIsbn('978-0-306-40615-7');
  expect(book).toEqual({ ...identity, source: 'google', key: olBook.workKey, pages: 501, language: 'Spanish',
    description: appleBook.description, genre: appleBook.genre, coverUrl: olBook.coverUrl,
    isbn: '9780306406157', series: olBook.series, seriesIndex: 1 });
  expect(bne.lookupBne).not.toHaveBeenCalled();
  expect(auth.fetchGoogleIsbn).toHaveBeenCalledWith('9780306406157', expect.any(AbortSignal));
  expect(ol.lookupIsbn).toHaveBeenCalledWith('9780306406157');
});

test('Google and Open Library start together', async () => {
  let resolve!: (value: { book: null }) => void;
  vi.mocked(auth.fetchGoogleIsbn).mockReturnValue(new Promise(r => { resolve = r; }));
  const pending = sources.lookupByIsbn('0306406152');
  await vi.waitFor(() => expect(ol.lookupIsbn).toHaveBeenCalled());
  resolve({ book: null });
  expect((await pending)?.source).toBe('openLibrary');
});

test('falls through every field to the next source', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: { ...googleBook, pages: null, language: null, description: null } });
  vi.mocked(apple.findApple).mockResolvedValue({ ...appleBook, description: null, genre: null });
  const book = await sources.lookupByIsbn('0306406152');
  expect(book).toMatchObject({ pages: olBook.pages, language: olBook.language, description: olBook.description, genre: olBook.genre });
  expect(bne.lookupBne).not.toHaveBeenCalled();
});

test('BNE fills missing pages and language and Apple fills a missing OL cover with attribution', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: { ...googleBook, pages: null, language: null } });
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, pages: null, language: null, coverUrl: null });
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ pages: 603, language: 'French', coverUrl: appleBook.coverUrl });
});

test('Google is the last fallback for cover and genre, and second for description', async () => {
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, coverUrl: null, genre: null });
  vi.mocked(apple.findApple).mockResolvedValue(null);
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ coverUrl: googleBook.coverUrl, genre: 'History', description: googleBook.description });
});

test('BNE identifies the book when the first two have no match', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: null }); vi.mocked(ol.lookupIsbn).mockResolvedValue(null);
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ source: 'bne', title: identity.title, pages: 603, key: null });
});

test.each(['google', 'openLibrary', 'bne', 'apple'] as const)('a failing %s does not fail a scan', async name => {
  if (name === 'google') vi.mocked(auth.fetchGoogleIsbn).mockRejectedValue(new Error('offline'));
  if (name === 'openLibrary') vi.mocked(ol.lookupIsbn).mockRejectedValue(new Error('offline'));
  if (name === 'bne') {
    vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: { ...googleBook, pages: null } });
    vi.mocked(ol.lookupIsbn).mockResolvedValue(null); vi.mocked(bne.lookupBne).mockRejectedValue(new Error('offline'));
  }
  if (name === 'apple') vi.mocked(apple.findApple).mockRejectedValue(new Error('offline'));
  expect(await sources.lookupByIsbn('0306406152')).not.toBeNull();
});

test.each([['google', 5000], ['openLibrary', 10000], ['bne', 5000], ['apple', 5000]] as const)('a hanging %s times out alone after %i ms', async (name, limit) => {
  vi.useFakeTimers(); const never = new Promise<never>(() => {});
  if (name === 'google') vi.mocked(auth.fetchGoogleIsbn).mockReturnValue(never);
  if (name === 'openLibrary') vi.mocked(ol.lookupIsbn).mockReturnValue(never);
  if (name === 'bne') {
    vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: { ...googleBook, pages: null } });
    vi.mocked(ol.lookupIsbn).mockResolvedValue(null); vi.mocked(bne.lookupBne).mockReturnValue(never);
  }
  if (name === 'apple') vi.mocked(apple.findApple).mockReturnValue(never);
  const pending = sources.lookupByIsbn('0306406152');
  await vi.advanceTimersByTimeAsync(limit);
  expect(await pending).not.toBeNull();
});

test('Open Library gets longer, since one scan there takes 3 to 5 seconds', async () => {
  vi.useFakeTimers();
  vi.mocked(auth.fetchLookupConfig).mockResolvedValue({ google: false, country: 'es' });
  vi.mocked(ol.lookupIsbn).mockReturnValue(new Promise(resolve => setTimeout(() => resolve(olBook), 8000)));
  const pending = sources.lookupByIsbn('0306406152');
  await vi.advanceTimersByTimeAsync(8000);
  expect(await pending).toMatchObject({ source: 'openLibrary', key: olBook.workKey });
});

test('a scan only says "not found" when every source asked has answered', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockRejectedValue(new Error('offline'));
  vi.mocked(ol.lookupIsbn).mockRejectedValue(new Error('offline'));
  vi.mocked(bne.lookupBne).mockRejectedValue(new Error('offline'));
  await expect(sources.lookupByIsbn('0306406152')).rejects.toThrow();
  vi.mocked(bne.lookupBne).mockResolvedValue(null);
  await expect(sources.lookupByIsbn('0306406152')).rejects.toThrow();
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: null });
  await expect(sources.lookupByIsbn('0306406152')).rejects.toThrow();
  vi.mocked(ol.lookupIsbn).mockResolvedValue(null);
  expect(await sources.lookupByIsbn('0306406152')).toBeNull();
  expect(apple.findApple).not.toHaveBeenCalled();
});

test('nobody having the book gives null', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: null }); vi.mocked(ol.lookupIsbn).mockResolvedValue(null);
  vi.mocked(bne.lookupBne).mockResolvedValue(null);
  expect(await sources.lookupByIsbn('0306406152')).toBeNull();
});

test('no key means no Google request in scan, search or completion', async () => {
  vi.mocked(auth.fetchLookupConfig).mockResolvedValue({ google: false, country: 'gb' });
  vi.mocked(apple.searchApple).mockResolvedValue([]);
  expect((await sources.lookupByIsbn('0306406152'))?.source).toBe('openLibrary');
  expect((await sources.searchByTitle('Reina roja'))[0].source).toBe('openLibrary');
  await sources.completeBook(pick());
  expect(auth.fetchGoogleIsbn).not.toHaveBeenCalled(); expect(auth.fetchGoogleSearch).not.toHaveBeenCalled();
  expect(apple.findApple).toHaveBeenCalledWith(identity.title, identity.author, 'gb');
});

test('no key does not count as an answered identifying source', async () => {
  vi.mocked(auth.fetchLookupConfig).mockResolvedValue({ google: false, country: 'es' });
  vi.mocked(ol.lookupIsbn).mockRejectedValue(new Error('offline')); vi.mocked(bne.lookupBne).mockRejectedValue(new Error('offline'));
  await expect(sources.lookupByIsbn('0306406152')).rejects.toThrow();
});

test('search uses the first nonempty source, returns at most six, and preserves Apple attribution', async () => {
  vi.mocked(apple.searchApple).mockResolvedValue(Array.from({ length: 8 }, (_, i) => ({ ...appleBook, title: `Book ${i}` })));
  const books = await sources.searchByTitle('Book');
  expect(books).toHaveLength(6); expect(books[0]).toMatchObject({ source: 'apple', coverUrl: appleBook.coverUrl });
  expect(auth.fetchGoogleSearch).not.toHaveBeenCalled(); expect(ol.searchOpenLibrary).not.toHaveBeenCalled();
});

test('search falls through Apple failure and Google empty results', async () => {
  vi.mocked(apple.searchApple).mockRejectedValue(new Error('403')); vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [] });
  expect((await sources.searchByTitle('Reina roja'))[0].source).toBe('openLibrary');
});

test('search falls through empty Apple results to Google', async () => {
  vi.mocked(apple.searchApple).mockResolvedValue([]);
  expect((await sources.searchByTitle('Reina roja'))[0].source).toBe('google');
  expect(ol.searchOpenLibrary).not.toHaveBeenCalled();
});

test('search only says "no matches" when every source asked has answered', async () => {
  vi.mocked(apple.searchApple).mockRejectedValue(new Error('offline'));
  vi.mocked(auth.fetchGoogleSearch).mockRejectedValue(new Error('offline'));
  vi.mocked(ol.searchOpenLibrary).mockRejectedValue(new Error('offline'));
  await expect(sources.searchByTitle('Reina roja')).rejects.toThrow();
  vi.mocked(ol.searchOpenLibrary).mockResolvedValue([]);
  await expect(sources.searchByTitle('Reina roja')).rejects.toThrow();
  vi.mocked(apple.searchApple).mockResolvedValue([]); vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [] });
  expect(await sources.searchByTitle('Reina roja')).toEqual([]);
});

test('search excludes unrequested supplements from every provider', async () => {
  vi.mocked(apple.searchApple).mockResolvedValue([{ ...appleBook, title: 'Reina roja: resumen' }]);
  vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [{ ...googleBook, title: 'Reina roja: graphic novel' }] });
  vi.mocked(ol.searchOpenLibrary).mockResolvedValue([{ ...olSearchBook(), title: 'Reina roja: pack' }]);
  expect(await sources.searchByTitle('Reina roja')).toEqual([]);
});

test.each(['google', 'openLibrary', 'apple'])('a slow search source %s is bounded', async name => {
  const limit = name === 'openLibrary' ? 10000 : 5000;
  vi.useFakeTimers(); const never = new Promise<never>(() => {});
  vi.mocked(apple.searchApple).mockResolvedValue([]); vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [] });
  if (name === 'apple') vi.mocked(apple.searchApple).mockReturnValue(never);
  if (name === 'google') vi.mocked(auth.fetchGoogleSearch).mockReturnValue(never);
  if (name === 'openLibrary') vi.mocked(ol.searchOpenLibrary).mockReturnValue(never);
  const pending = sources.searchByTitle('Reina roja').catch(() => 'failed');
  await vi.advanceTimersByTimeAsync(limit);
  if (name === 'openLibrary') expect(await pending).toBe('failed');
  else expect(await pending).toHaveLength(1);
});

test('completion applies field priorities, preserves pick identity and never mutates the pick', async () => {
  const picked = pick({ ...appleBook, title: 'REINA ROJA', author: 'Gómez-Jurado, Juan' });
  const original = { ...picked };
  expect(await sources.completeBook(picked)).toEqual({ ...picked, pages: 501, language: 'Spanish',
    coverUrl: olBook.coverUrl, key: olBook.workKey, series: olBook.series, seriesIndex: 1 });
  expect(picked).toEqual(original); expect(apple.findApple).not.toHaveBeenCalled();
  expect(ol.fetchWorkDetails).toHaveBeenCalledWith(olBook.workKey);
  expect(ol.findOpenLibraryWorks).toHaveBeenCalledWith(picked.title, picked.author);
  expect(auth.fetchGoogleSearch).toHaveBeenCalledWith(expect.stringContaining(picked.author), expect.any(AbortSignal));
});

test('completion takes what the best Open Library match lacks from its other matches', async () => {
  vi.mocked(auth.fetchLookupConfig).mockResolvedValue({ google: false, country: 'es' });
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([{ ...olSearchBook(), pages: null, coverUrl: null },
    { ...olSearchBook(), author: 'Jane Smith', pages: 999 }, { ...olSearchBook(), key: '/works/OL2W', pages: 568 }]);
  expect(await sources.completeBook(pick())).toMatchObject({ key: olBook.workKey, pages: 568, coverUrl: olBook.coverUrl });
});

test('completion asks Apple for picks from other providers', async () => {
  expect(await sources.completeBook(pick({ source: 'google' }))).toMatchObject({ description: appleBook.description, genre: appleBook.genre });
  expect(apple.findApple).toHaveBeenCalled();
});

test.each(['another author', 'summary'])('completion ignores a same-titled %s from every source', async variant => {
  const wrong = variant === 'another author' ? { author: 'Jane Smith' } : { title: 'Reina roja: summary' };
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([{ ...olSearchBook(), ...wrong }]);
  vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [{ ...googleBook, ...wrong }] });
  vi.mocked(apple.findApple).mockResolvedValue({ ...appleBook, ...wrong });
  const picked = pick({ source: 'bne', series: null, seriesIndex: null });
  expect(await sources.completeBook(picked)).toEqual(picked);
  expect(ol.fetchWorkDetails).not.toHaveBeenCalled();
});

test.each([
  ['has no author', { author: 'Unknown' }],
  ['words the title differently', { title: 'Reina roja. - 4. edición' }],
])('a scan keeps the Open Library record when it %s, because the ISBN matched', async (_, difference) => {
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, ...difference });
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ ...identity, key: olBook.workKey, coverUrl: olBook.coverUrl });
});

test('a scan takes a missing author from the next source that has one', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: null });
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, author: 'Unknown' });
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ ...identity, description: appleBook.description });
  expect(apple.findApple).toHaveBeenCalledWith(identity.title, identity.author, 'es');
});

test('without any author Apple is not asked, since the match could not be checked', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: null });
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, author: 'Unknown' });
  vi.mocked(bne.lookupBne).mockResolvedValue(null);
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ title: identity.title, author: '', description: olBook.description });
  expect(apple.findApple).not.toHaveBeenCalled();
});

test('scan ignores conflicting books from OL, BNE and Apple', async () => {
  vi.mocked(auth.fetchGoogleIsbn).mockResolvedValue({ book: { ...googleBook, pages: null } });
  vi.mocked(ol.lookupIsbn).mockResolvedValue({ ...olBook, title: 'Another book', author: 'Jane Smith' });
  vi.mocked(bne.lookupBne).mockResolvedValue({ ...bneBook, title: 'Another book', author: 'Jane Smith' });
  vi.mocked(apple.findApple).mockResolvedValue({ ...appleBook, author: 'Jane Smith' });
  expect(await sources.lookupByIsbn('0306406152')).toMatchObject({ pages: null, key: null, coverUrl: googleBook.coverUrl,
    description: googleBook.description, genre: 'History', series: null });
});

test('completion keeps populated fields when enrichment fails', async () => {
  vi.mocked(ol.findOpenLibraryWorks).mockRejectedValue(new Error('offline'));
  vi.mocked(auth.fetchGoogleSearch).mockRejectedValue(new Error('offline'));
  vi.mocked(apple.findApple).mockRejectedValue(new Error('offline'));
  const picked = pick({ source: 'google', pages: 42, description: 'Keep', series: 'Keep', seriesIndex: 2 });
  expect(await sources.completeBook(picked)).toEqual(picked);
});

test('a late completion cannot contaminate another pick', async () => {
  let resolve!: (value: ReturnType<typeof olSearchBook>[]) => void;
  vi.mocked(ol.findOpenLibraryWorks).mockReturnValueOnce(new Promise(r => { resolve = r; }));
  const first = sources.completeBook(pick());
  await vi.waitFor(() => expect(ol.findOpenLibraryWorks).toHaveBeenCalledTimes(1));
  const second = await sources.completeBook(pick({ title: 'Different book', author: 'Different writer' }));
  resolve([olSearchBook()]); await first;
  expect(second).toMatchObject({ title: 'Different book', pages: null, key: null });
});

test('completion never rejects, even when all sources hang', async () => {
  vi.useFakeTimers(); const never = new Promise<never>(() => {});
  vi.mocked(ol.findOpenLibraryWorks).mockReturnValue(never); vi.mocked(auth.fetchGoogleSearch).mockReturnValue(never);
  vi.mocked(apple.findApple).mockReturnValue(never);
  const picked = pick({ source: 'bne' }); const pending = sources.completeBook(picked);
  await vi.advanceTimersByTimeAsync(10000);
  expect(await pending).toEqual(picked);
});

test('existing public lookup and search names delegate to the new sources', async () => {
  const api = await import('../api/bookLookup');
  expect((await api.lookupISBN('0306406152'))?.source).toBe('google');
  expect((await api.searchBooks('Reina roja'))[0].source).toBe('apple');
  expect(await api.searchBooks('ab')).toEqual([]);
});

test('completion takes nothing from another book of the same series', async () => {
  const other = { title: 'Star Wars: Heir to the Empire', author: 'Timothy Zahn' };
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([{ ...olSearchBook(), ...other }]);
  vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [{ ...googleBook, ...other }] });
  const picked = pick({ title: 'Star Wars: Thrawn', author: 'Timothy Zahn', series: null, seriesIndex: null });
  expect(await sources.completeBook(picked)).toEqual(picked);
});

test('completion prefers the source record with the exact title', async () => {
  const thrawn = { title: 'Star Wars: Thrawn', author: 'Timothy Zahn' };
  vi.mocked(ol.findOpenLibraryWorks).mockResolvedValue([]);
  vi.mocked(auth.fetchGoogleSearch).mockResolvedValue({ books: [{ ...googleBook, ...thrawn, title: 'Star Wars', pages: 9 }, { ...googleBook, ...thrawn, pages: 448 }] });
  expect((await sources.completeBook(pick(thrawn))).pages).toBe(448);
});
