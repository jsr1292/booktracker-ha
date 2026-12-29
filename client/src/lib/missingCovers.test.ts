import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';

const mocks = vi.hoisted(() => ({ rows: new Map<number, Book>(), checkImage: vi.fn(), findCover: vi.fn(), saveCover: vi.fn() }));
vi.mock('./coverImage', () => ({ checkImage: mocks.checkImage }));
vi.mock('./bookSources', () => ({ findCover: mocks.findCover }));
vi.mock('./db', () => ({ db: { books: { get: (id: number) => Promise.resolve(mocks.rows.get(id)) } }, saveCover: mocks.saveCover }));

import { findMissingCovers } from './missingCovers';

const book = (id: number, cover_url: string | null = null): Book => ({ id, title: `Book ${id}`, author: 'Writer', status: 'planned', cover_url,
  created_at: '2026-01-01', updated_at: '2026-01-01' });
const ol = 'https://covers.openlibrary.org/b/id/1-M.jpg';

beforeEach(() => {
  mocks.rows.clear(); vi.resetAllMocks();
  mocks.checkImage.mockResolvedValue('ok');
  mocks.findCover.mockResolvedValue('none');
  mocks.saveCover.mockImplementation(async (id: number, url: string, previous: string | null) => {
    const current = mocks.rows.get(id);
    if (!current || (current.cover_url ?? null) !== previous) return null;
    const saved = { ...current, cover_url: url }; mocks.rows.set(id, saved); return saved;
  });
});
afterEach(() => vi.useRealTimers());

test('keeps loaded covers and searches only missing or broken ones', async () => {
  const books = [book(1, 'https://example.com/good.jpg'), book(2), book(3, 'https://example.com/broken.jpg')];
  books.forEach(b => mocks.rows.set(b.id!, b));
  mocks.checkImage.mockImplementation(async (url: string) => url.includes('broken') ? 'broken' : 'ok');
  mocks.findCover.mockResolvedValue({ url: 'https://example.com/new.jpg' });
  const saved: Book[] = [];
  const report = await findMissingCovers(books, { onSaved: b => saved.push(b) });
  expect(report.found.map(b => b.id)).toEqual([2, 3]);
  expect(saved).toEqual(report.found);
  expect(mocks.findCover).toHaveBeenCalledTimes(2);
  expect(mocks.saveCover).toHaveBeenCalledWith(3, 'https://example.com/new.jpg', 'https://example.com/broken.jpg');
});

test('Open Library outage leaves its broken covers untouched; a working host allows searching', async () => {
  const books = [book(1, ol), book(2, 'https://covers.openlibrary.org/b/id/2-M.jpg')];
  books.forEach(b => mocks.rows.set(b.id!, b));
  mocks.checkImage.mockResolvedValueOnce('broken').mockResolvedValueOnce('broken').mockResolvedValueOnce('unknown');
  expect((await findMissingCovers(books)).unanswered.map(b => b.id)).toEqual([1, 2]);
  expect(mocks.checkImage).toHaveBeenCalledWith('https://covers.openlibrary.org/b/id/8739161-M.jpg?default=false');
  expect(mocks.findCover).not.toHaveBeenCalled();
  mocks.checkImage.mockReset().mockResolvedValueOnce('broken').mockResolvedValueOnce('ok').mockResolvedValueOnce('broken');
  expect((await findMissingCovers(books)).none.map(b => b.id)).toEqual([1]);
});

test('unknown checks and changed or deleted books are never searched or saved', async () => {
  const books = [book(1, 'https://example.com/unknown.jpg'), book(2), book(3)];
  books.forEach(b => mocks.rows.set(b.id!, b));
  mocks.checkImage.mockResolvedValue('unknown');
  mocks.findCover.mockImplementation(async (b: Book) => {
    if (b.id === 2) { mocks.rows.set(2, { ...b, cover_url: 'https://example.com/manual.jpg' }); mocks.rows.delete(3); }
    return { url: 'https://example.com/new.jpg' };
  });
  const report = await findMissingCovers(books);
  expect(report.unanswered.map(b => b.id)).toEqual([1]);
  expect(report.found).toEqual([]);
  expect(mocks.rows.get(2)?.cover_url).toBe('https://example.com/manual.jpg');
  expect(mocks.saveCover).toHaveBeenCalledTimes(1);
});

test('failed save is unanswered and the next book still runs', async () => {
  const books = [book(1), book(2)]; books.forEach(b => mocks.rows.set(b.id!, b));
  mocks.findCover.mockResolvedValue({ url: 'https://example.com/new.jpg' });
  mocks.saveCover.mockRejectedValueOnce(new Error('offline'));
  const report = await findMissingCovers(books);
  expect(report.unanswered.map(b => b.id)).toEqual([1]);
  expect(report.found.map(b => b.id)).toEqual([2]);
});

test('checks at most six covers at once and ignores books without an id', async () => {
  const books = Array.from({ length: 8 }, (_, i) => book(i + 1, `https://example.com/${i}.jpg`));
  books.push({ ...book(9), id: undefined });
  books.forEach(b => { if (b.id) mocks.rows.set(b.id, b); });
  let active = 0; let peak = 0;
  const releases: Array<() => void> = [];
  mocks.checkImage.mockImplementation(() => new Promise(resolve => {
    peak = Math.max(peak, ++active);
    releases.push(() => { active--; resolve('ok'); });
  }));
  const run = findMissingCovers(books);
  await vi.waitFor(() => expect(releases).toHaveLength(6));
  releases.splice(0).forEach(release => release());
  await vi.waitFor(() => expect(releases).toHaveLength(2));
  releases.splice(0).forEach(release => release());
  expect((await run).found).toEqual([]);
  expect(peak).toBe(6);
  expect(mocks.findCover).not.toHaveBeenCalled();
});

test('abort between books stops before another search', async () => {
  const books = [book(1), book(2)]; books.forEach(b => mocks.rows.set(b.id!, b));
  const controller = new AbortController();
  mocks.findCover.mockImplementation(async () => { controller.abort(); return { url: 'https://example.com/new.jpg' }; });
  const report = await findMissingCovers(books, { signal: controller.signal });
  expect(report.stopped).toBe(true);
  expect(mocks.findCover).toHaveBeenCalledTimes(1);
  expect(mocks.saveCover).not.toHaveBeenCalled();
});

test('Apple requests across runs wait 3.1 seconds and abort ends the wait', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  const times: number[] = [];
  mocks.findCover.mockImplementation(async (_b: Book, options: { beforeApple: () => Promise<void> }) => {
    await options.beforeApple(); times.push(Date.now()); return 'none';
  });
  const first = book(1); mocks.rows.set(1, first);
  await findMissingCovers([first]);
  const second = book(2); mocks.rows.set(2, second);
  const pending = findMissingCovers([second]);
  await vi.advanceTimersByTimeAsync(3099);
  expect(times).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(times[1] - times[0]).toBe(3100);
  const third = book(3); mocks.rows.set(3, third);
  const controller = new AbortController();
  const aborted = findMissingCovers([third], { signal: controller.signal });
  await vi.advanceTimersByTimeAsync(1);
  controller.abort();
  expect((await aborted).stopped).toBe(true);
  expect(times).toHaveLength(2);
});

test('a cover that failed once but loads when tried again is left alone', async () => {
  const blip = book(1, 'https://example.com/blip.jpg'); mocks.rows.set(1, blip);
  mocks.checkImage.mockResolvedValueOnce('broken').mockResolvedValueOnce('ok');
  const report = await findMissingCovers([blip]);
  expect(report).toEqual({ found: [], none: [], unanswered: [], stopped: false });
  expect(mocks.findCover).not.toHaveBeenCalled();
});

test('a cover that failed once and then cannot be checked is not searched', async () => {
  const slow = book(1, 'https://example.com/slow.jpg'); mocks.rows.set(1, slow);
  mocks.checkImage.mockResolvedValueOnce('broken').mockResolvedValueOnce('unknown');
  expect((await findMissingCovers([slow])).unanswered.map(b => b.id)).toEqual([1]);
  expect(mocks.findCover).not.toHaveBeenCalled();
});

test('abort while covers are still loading ends the run at once', async () => {
  const slow = book(1, 'https://example.com/slow.jpg'); mocks.rows.set(1, slow);
  mocks.checkImage.mockReturnValue(new Promise(() => {}));
  const controller = new AbortController();
  const run = findMissingCovers([slow], { signal: controller.signal });
  controller.abort();
  expect((await run).stopped).toBe(true);
});
