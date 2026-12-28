import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Book } from '../types';

vi.mock('../lib/db', () => ({ updateBook: vi.fn() }));

import BookList from './BookList';

afterEach(cleanup);

const book = (id: number, status: Book['status']): Book => ({
  id, title: `Book ${id}`, author: `Author ${id}`, status,
  created_at: '2026-10-30T00:00:00.000Z', updated_at: '2026-10-30T00:00:00.000Z',
});
const list = (books: Book[]) =>
  render(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} />);

test('the total counts pinned reading and planned books', () => {
  list([book(1, 'reading'), book(2, 'planned'), book(3, 'finished')]);
  expect(screen.getByText(/3 total/)).toBeTruthy();
});

test('a library of only reading and planned books is not called empty', () => {
  list([book(1, 'reading'), book(2, 'planned')]);
  expect(screen.queryByText('No books found')).toBeNull();
  expect(screen.queryByText('No books match your filters')).toBeNull();
});

test('each book appears once in the all view', () => {
  list([book(1, 'reading'), book(2, 'planned'), book(3, 'finished')]);
  for (const title of ['Book 1', 'Book 2', 'Book 3']) expect(screen.getAllByText(title)).toHaveLength(1);
});

test('search matches title or author, ignoring case and accents', () => {
  const books = [{ ...book(1, 'finished'), title: 'Cien años de soledad', author: 'Gabriel García Márquez' }, { ...book(2, 'finished'), title: 'Dune', author: 'Frank Herbert' }];
  list(books);
  fireEvent.change(screen.getByPlaceholderText('Search title or author'), { target: { value: 'garcia' } });
  expect(screen.getByText('Cien años de soledad')).toBeTruthy();
  expect(screen.queryByText('Dune')).toBeNull();
  expect(screen.getByText(/1 of 2/)).toBeTruthy();
});

test('status tabs narrow the list and show one flat list', () => {
  list([book(1, 'reading'), book(2, 'planned'), book(3, 'finished')]);
  fireEvent.click(screen.getByRole('button', { name: /^Planned/ }));
  expect(screen.getByText('Book 2')).toBeTruthy();
  expect(screen.queryByText('Book 1')).toBeNull();
  expect(screen.queryByText('Book 3')).toBeNull();
});

test('author and genre filters are single controls, not one chip per value', () => {
  const books = Array.from({ length: 40 }, (_, i) => ({ ...book(i + 1, 'finished'), genre: `Genre ${i}` }));
  list(books);
  fireEvent.change(screen.getByLabelText('Author'), { target: { value: 'Author 7' } });
  expect(screen.getByText('Book 7')).toBeTruthy();
  expect(screen.queryByText('Book 8')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Author 8' })).toBeNull();
});

const seriesBook = (id: number, title: string, series_index: number | null, series = 'Saga'): Book =>
  ({ ...book(id, 'finished'), title, series, series_index });
const rowTitles = () => screen.getAllByText(/^Vol /).map(el => el.textContent);

test('series filter appears only when the library has series and sorts by series_index', () => {
  list([book(9, 'finished')]);
  expect(screen.queryByLabelText('Series')).toBeNull();
  cleanup();
  list([seriesBook(1, 'Vol 3', 3), seriesBook(2, 'Vol 1', 1), seriesBook(3, 'Vol 2 half', 1.5), seriesBook(4, 'Vol X unnumbered', null), seriesBook(5, 'Vol other', 1, 'Other')]);
  fireEvent.change(screen.getByLabelText('Series'), { target: { value: 'Saga' } });
  expect(rowTitles()).toEqual(['Vol 1', 'Vol 2 half', 'Vol 3', 'Vol X unnumbered']);
  expect(screen.getByText('#1.5')).toBeTruthy();
});

test('tag filter narrows to books with that tag, and re-reads show a count', () => {
  list([
    { ...book(1, 'finished'), tags: ['cozy'], past_reads: [{ date_started: null, date_finished: '2024-01-01', rating: null }] },
    { ...book(2, 'finished'), tags: ['grim'] },
  ]);
  expect(screen.getByText('re-read 1 times').className).toBe('sr-only');
  expect(screen.getByText('↻ 1').getAttribute('aria-hidden')).toBe('true');
  fireEvent.change(screen.getByLabelText('Tag'), { target: { value: 'cozy' } });
  expect(screen.getByText('Book 1')).toBeTruthy();
  expect(screen.queryByText('Book 2')).toBeNull();
});

test('an initial filter from the detail sheet is applied, and a new key re-applies it', () => {
  const books = [{ ...book(1, 'finished'), tags: ['cozy'] }, { ...book(2, 'finished'), tags: ['grim'] }];
  const { rerender } = render(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} initialFilter={{ key: 1, tag: 'cozy' }} />);
  expect(screen.queryByText('Book 2')).toBeNull();
  rerender(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} initialFilter={{ key: 2, tag: 'grim' }} />);
  expect(screen.queryByText('Book 1')).toBeNull();
  expect(screen.getByText('Book 2')).toBeTruthy();
});
