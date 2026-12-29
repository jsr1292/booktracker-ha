import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { checkImage } from './coverImage';

const google = 'https://books.google.com/books/content?id=123&img=1&zoom=1';
const googleSmall = 'https://books.google.com/books/content?id=123&img=1&zoom=5';
const openLibrary = 'https://covers.openlibrary.org/b/id/1-M.jpg?default=false';

/** What each address loads as: a size, or null for one that fails. Addresses not listed never answer. */
let images: Record<string, [number, number] | null>;
const fetchMock = vi.fn();

beforeEach(() => {
  images = {};
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('Image', class {
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(url: string) {
      if (!(url in images)) return;
      const size = images[url];
      if (size) [this.naturalWidth, this.naturalHeight] = size;
      queueMicrotask(() => size ? this.onload?.() : this.onerror?.());
    }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('loads the size the shelf shows; a real image is fine and a single pixel is not', async () => {
  images[openLibrary] = [180, 275];
  expect(await checkImage('https://covers.openlibrary.org/b/id/1-L.jpg?default=false')).toBe('ok');
  images[openLibrary] = [1, 1];
  expect(await checkImage(openLibrary)).toBe('broken');
});

test('Google "no image" picture is known by both of its sizes, from either address', async () => {
  images = { [google]: [128, 170], [googleSmall]: [57, 80] };
  expect(await checkImage(google)).toBe('broken');
  expect(await checkImage(googleSmall)).toBe('broken');
});

test.each([[128, 170], [60, 80]])('a real Google cover of 128x170 is kept, %ix%i at the other size', async (...size) => {
  images = { [google]: [128, 170], [googleSmall]: size as [number, number] };
  expect(await checkImage(google)).toBe('ok');
});

test('a suspicious Google cover whose other size does not load is not judged', async () => {
  images = { [google]: [128, 170], [googleSmall]: null };
  expect(await checkImage(google)).toBe('unknown');
});

test('those sizes mean nothing on other sites, nor do other sizes on Google', async () => {
  images = { 'https://example.com/a.jpg': [128, 170], [google]: [128, 198] };
  expect(await checkImage('https://example.com/a.jpg')).toBe('ok');
  expect(await checkImage(google)).toBe('ok');
});

test('an Open Library cover that fails to load is only broken when Open Library says it has none', async () => {
  const plain = 'https://covers.openlibrary.org/b/id/1-M.jpg';
  images = { [openLibrary]: null, [plain]: null };
  fetchMock.mockResolvedValueOnce({ status: 404 });
  expect(await checkImage(plain)).toBe('broken');
  expect(fetchMock.mock.lastCall![0]).toBe(openLibrary);
  expect(fetchMock.mock.lastCall![1]).toMatchObject({ redirect: 'manual' });
  // It has the cover, but the machine that keeps the image is down.
  fetchMock.mockResolvedValueOnce({ status: 0, type: 'opaqueredirect' });
  expect(await checkImage(openLibrary)).toBe('unknown');
  fetchMock.mockResolvedValueOnce({ status: 503 });
  expect(await checkImage(openLibrary)).toBe('unknown');
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  expect(await checkImage(openLibrary)).toBe('unknown');
});

test('elsewhere a failed image is broken, unless the phone is offline', async () => {
  images['https://example.com/a.jpg'] = null;
  expect(await checkImage('https://example.com/a.jpg')).toBe('broken');
  vi.stubGlobal('navigator', { onLine: false });
  expect(await checkImage('https://example.com/a.jpg')).toBe('unknown');
  expect(fetchMock).not.toHaveBeenCalled();
});

test('no answer in time is unknown', async () => {
  vi.useFakeTimers();
  const result = checkImage('https://example.com/slow.jpg', 20);
  await vi.advanceTimersByTimeAsync(20);
  expect(await result).toBe('unknown');
});
