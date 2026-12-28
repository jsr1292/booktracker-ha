import { afterEach, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Cover, { coverAt } from './Cover';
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
