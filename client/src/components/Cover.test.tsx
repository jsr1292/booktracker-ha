import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Cover, { coverAt } from './Cover';
import { checkImage } from '../lib/coverImage';
vi.mock('../lib/coverImage', async original => ({ ...await original<object>(), checkImage: vi.fn() }));
afterEach(cleanup);
const book = { title: 'Piranesi', author: 'Susanna Clarke', cover_url: 'https://covers.openlibrary.org/b/id/12-M.jpg' };
test('missing covers show title and author; shelf slots hide text', () => {
  const { rerender } = render(<Cover book={{ ...book, cover_url: null }} />);
  expect(screen.getByText(book.title)).toBeTruthy(); expect(screen.getByText(book.author)).toBeTruthy();
  rerender(<Cover book={{ ...book, cover_url: null }} label={false} />); expect(screen.queryByText(book.title)).toBeNull();
});
test.each(['error', 'placeholder'])('%s falls back', mode => {
  const { container } = render(<Cover book={book} label />);
  const img = screen.getByRole('img', { name: book.title });
  expect(img.getAttribute('loading')).toBe('lazy');
  if (mode === 'error') fireEvent.error(img);
  else { Object.defineProperty(img, 'naturalWidth', { value: 1 }); fireEvent.load(img); }
  expect(container.querySelector('img')).toBeNull(); expect(screen.getByText(book.title)).toBeTruthy();
});
test.each([['broken', 0], ['ok', 1], ['unknown', 1]] as const)('a Google image the size of its "no image" picture that turns out %s', async (result, shown) => {
  vi.mocked(checkImage).mockResolvedValue(result);
  const url = 'https://books.google.com/books/content?id=1&zoom=1';
  const { container } = render(<Cover book={{ ...book, cover_url: url }} />);
  const img = container.querySelector('img')!;
  Object.defineProperty(img, 'naturalWidth', { value: 128 }); Object.defineProperty(img, 'naturalHeight', { value: 170 });
  await act(async () => { fireEvent.load(img); });
  expect(checkImage).toHaveBeenCalledWith(url);
  expect(container.querySelectorAll('img')).toHaveLength(shown);
});
test('a changed URL retries the image and defaults to decorative alt', () => {
  const { container, rerender } = render(<Cover book={book} />); fireEvent.error(container.querySelector('img')!);
  rerender(<Cover book={{ ...book, cover_url: 'https://example.com/new.jpg' }} />);
  expect(container.querySelector('img')?.alt).toBe('');
});
test.each([
  ['https://covers.openlibrary.org/b/id/1-M.jpg', 'https://covers.openlibrary.org/b/id/1-L.jpg'],
  ['https://covers.openlibrary.org/b/isbn/1-S.jpg?default=false', 'https://covers.openlibrary.org/b/isbn/1-L.jpg?default=false'],
  ['https://example.com/1-M.jpg', 'https://example.com/1-M.jpg'],
])('resizes %s', (url, expected) => expect(coverAt(url, 'L')).toBe(expected));

test.each([
  ['S', '200x200bb'], ['M', '400x400bb'], ['L', '1000x1000bb'],
] as const)('resizes Apple cover to %s and keeps its store fragment', (size, dimension) => {
  expect(coverAt('https://is1-ssl.mzstatic.com/image/thumb/book/100x100bb.jpg#apple=es/123', size))
    .toBe(`https://is1-ssl.mzstatic.com/image/thumb/book/${dimension}.jpg#apple=es/123`);
});
