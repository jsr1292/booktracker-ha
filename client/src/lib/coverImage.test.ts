import { afterEach, expect, test, vi } from 'vitest';
import { checkImage, isRealCover } from './coverImage';

const google = 'https://books.google.com/books/content?id=123';

test('rejects tiny images and the two Google placeholders only on Google', () => {
  expect(isRealCover(google, 128, 170)).toBe(false);
  expect(isRealCover(google, 57, 80)).toBe(false);
  expect(isRealCover(google, 128, 198)).toBe(true);
  expect(isRealCover('https://example.com/image.jpg', 128, 170)).toBe(true);
  expect(isRealCover(google, 1, 200)).toBe(false);
});

class TestImage {
  static latest: TestImage;
  src = '';
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { TestImage.latest = this; }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('checks the shelf size and distinguishes real, broken and offline images', async () => {
  vi.stubGlobal('Image', TestImage);
  const url = 'https://covers.openlibrary.org/b/id/1-L.jpg';
  const real = checkImage(url);
  expect(TestImage.latest.src).toBe('https://covers.openlibrary.org/b/id/1-M.jpg');
  TestImage.latest.naturalWidth = 180;
  TestImage.latest.naturalHeight = 275;
  TestImage.latest.onload?.();
  expect(await real).toBe('ok');
  const broken = checkImage(google);
  TestImage.latest.naturalWidth = 128;
  TestImage.latest.naturalHeight = 170;
  TestImage.latest.onload?.();
  expect(await broken).toBe('broken');
  const error = checkImage(url);
  TestImage.latest.onerror?.();
  expect(await error).toBe('broken');
  vi.stubGlobal('navigator', { onLine: false });
  const offline = checkImage(url);
  TestImage.latest.onerror?.();
  expect(await offline).toBe('unknown');
});

test('timeout is unknown', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('Image', TestImage);
  const result = checkImage(google, 20);
  await vi.advanceTimersByTimeAsync(20);
  expect(await result).toBe('unknown');
});
