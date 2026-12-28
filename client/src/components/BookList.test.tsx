import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Book } from '../types';

vi.mock('../lib/db', () => ({ updateBook: vi.fn() }));

import BookList from './BookList';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(cleanup);

const book = (id: number, status: Book['status']): Book => ({
  id, title: `Book ${id}`, author: `Author ${id}`, status,
  created_at: '2026-10-30T00:00:00.000Z', updated_at: '2026-10-30T00:00:00.000Z',
});
const list = (books: Book[]) =>
  render(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} />);
const openFilters = () => fireEvent.click(screen.getByRole('button', { name: 'Filter and sort' }));
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** A book's one button, whichever view it is in. */
const cell = (title: string, author: string) => screen.queryByRole('button', { name: `${title}, ${author}` });
const order = () => screen.getAllByRole('button', { name: /, / }).map(el => el.getAttribute('aria-label')!.split(', ')[0]);
const dot = () => screen.getByRole('button', { name: 'Filter and sort' }).querySelector('.header-button__dot');

test('the All tab counts reading and planned books too', () => {
  list([book(1, 'reading'), book(2, 'planned'), book(3, 'finished')]);
  expect(screen.getByRole('button', { name: 'All 3' }).getAttribute('aria-pressed')).toBe('true');
});

test('a library of only reading and planned books is not called empty', () => {
  list([book(1, 'reading'), book(2, 'planned')]);
  expect(screen.queryByText('No books match')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add your first book' })).toBeNull();
});

test('each book is one button named by title and author', () => {
  list([book(1, 'reading'), book(2, 'planned'), book(3, 'finished')]);
  for (const i of [1, 2, 3]) expect(screen.getAllByRole('button', { name: `Book ${i}, Author ${i}` })).toHaveLength(1);
});

test('tapping a book opens it, in both views', () => {
  const open = vi.fn();
  render(<BookList books={[book(1, 'finished')]} onDelete={vi.fn()} onOpenDetail={open} onAddBook={vi.fn()} />);
  fireEvent.click(cell('Book 1', 'Author 1')!);
  openFilters();
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  fireEvent.click(cell('Book 1', 'Author 1')!);
  expect(open).toHaveBeenCalledTimes(2);
});

test('under a cover: progress, stars or the status word', () => {
  list([
    { ...book(1, 'reading'), pages: 200, current_page: 50 },
    book(2, 'reading'),
    { ...book(3, 'finished'), rating: 4 },
    book(4, 'finished'),
    book(5, 'planned'),
  ]);
  const meta = (i: number) => document.getElementById(cell(`Book ${i}`, `Author ${i}`)!.getAttribute('aria-describedby')!)!;
  expect(meta(1).textContent).toBe('Page 50 of 200');
  expect(meta(1).querySelector('.lb-bar')).toBeTruthy();
  expect(meta(2).textContent).toBe('Reading');
  expect(meta(3).textContent).toBe('★★★★4 out of 5');
  expect(meta(4).textContent).toBe('Finished');
  expect(meta(5).textContent).toBe('Planned');
});

test('in All, books in progress come first and then the chosen sort', () => {
  list([
    { ...book(1, 'finished'), title: 'Beta', date_finished: '2026-03-01' },
    { ...book(2, 'planned'), title: 'Alpha' },
    { ...book(3, 'reading'), title: 'Zulu', date_started: '2020-01-01' },
    { ...book(4, 'finished'), title: 'Gamma', date_finished: '2026-05-01' },
  ]);
  expect(order()).toEqual(['Zulu', 'Gamma', 'Beta', 'Alpha']);
  expect(dot()).toBeNull();
  openFilters();
  pick('Sort', 'title');
  expect(order()).toEqual(['Zulu', 'Alpha', 'Beta', 'Gamma']);
  expect(dot()).toBeTruthy();
});

test('the view is remembered', () => {
  list([book(1, 'finished')]);
  expect(document.querySelector('.lb-grid')).toBeTruthy();
  openFilters();
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(localStorage.getItem('booktracker_library_view')).toBe('list');
  cleanup();
  list([book(1, 'finished')]);
  expect(document.querySelector('.lb-grid')).toBeNull();
  expect(document.querySelector('.lb-list')).toBeTruthy();
});

test('the Abandoned tab only shows when there is such a book', () => {
  list([book(1, 'finished')]);
  expect(screen.queryByRole('button', { name: /^Abandoned/ })).toBeNull();
  cleanup();
  list([book(1, 'abandoned')]);
  expect(screen.getByRole('button', { name: /^Abandoned/ })).toBeTruthy();
});

test('an empty library offers to add the first book', () => {
  const add = vi.fn();
  render(<BookList books={[]} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={add} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add your first book' }));
  expect(add).toHaveBeenCalled();
  expect(screen.queryByRole('searchbox')).toBeNull();
});

test('nothing matching says so and can be cleared', () => {
  list([book(1, 'finished')]);
  fireEvent.change(screen.getByPlaceholderText('Search title or author'), { target: { value: 'zzz' } });
  expect(screen.getByText('No books match')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(cell('Book 1', 'Author 1')).toBeTruthy();
});

test('a status from a link is visible and can be cleared; a tapped tab needs no extra line', () => {
  const books = [book(1, 'planned'), book(2, 'finished')];
  render(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} initialFilter={{ key: 1, status: 'planned' }} />);
  expect(screen.getByText('1 of 2')).toBeTruthy();
  expect(dot()).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(screen.queryByText(/ of 2/)).toBeNull();
  expect(dot()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Planned/ }));
  expect(screen.queryByText(/ of 2/)).toBeNull();
});

test('touches in the filter sheet do not reach pull to refresh', () => {
  const touch = vi.fn();
  render(<div onTouchStart={touch}><BookList books={[book(1, 'finished')]} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} /></div>);
  openFilters();
  fireEvent.touchStart(screen.getByRole('dialog'), { touches: [{ clientX: 0, clientY: 0 }] });
  expect(touch).not.toHaveBeenCalled();
});

test('the sheet Clear resets sort and filters and leaves the sheet open', () => {
  list([book(1, 'finished'), book(2, 'finished')]);
  openFilters();
  pick('Sort', 'title');
  pick('Author', 'Author 1');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear' }));
  expect((screen.getByLabelText('Sort') as HTMLSelectElement).value).toBe('recent');
  expect(cell('Book 2', 'Author 2')).toBeTruthy();
  expect(dot()).toBeNull();
});

test('search matches title or author, ignoring case and accents', () => {
  const books = [{ ...book(1, 'finished'), title: 'Cien años de soledad', author: 'Gabriel García Márquez' }, { ...book(2, 'finished'), title: 'Dune', author: 'Frank Herbert' }];
  list(books);
  fireEvent.change(screen.getByPlaceholderText('Search title or author'), { target: { value: 'garcia' } });
  expect(cell('Cien años de soledad', 'Gabriel García Márquez')).toBeTruthy();
  expect(cell('Dune', 'Frank Herbert')).toBeNull();
  expect(screen.getByText(/1 of 2/)).toBeTruthy();
});

test('status tabs narrow the list and show one flat list', () => {
  list([book(1, 'reading'), book(2, 'planned'), book(3, 'finished')]);
  fireEvent.click(screen.getByRole('button', { name: /^Planned/ }));
  expect(cell('Book 2', 'Author 2')).toBeTruthy();
  expect(cell('Book 1', 'Author 1')).toBeNull();
  expect(cell('Book 3', 'Author 3')).toBeNull();
});

test('author and genre filters are single controls, not one chip per value', () => {
  const books = Array.from({ length: 40 }, (_, i) => ({ ...book(i + 1, 'finished'), genre: `Genre ${i}` }));
  list(books);
  openFilters();
  pick('Author', 'Author 7');
  expect(cell('Book 7', 'Author 7')).toBeTruthy();
  expect(cell('Book 8', 'Author 8')).toBeNull();
  expect(screen.getByText('1 of 40')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Author 8' })).toBeNull();
});

const seriesBook = (id: number, title: string, series_index: number | null, series = 'Saga'): Book =>
  ({ ...book(id, 'finished'), title, series, series_index });
test('series filter appears only when the library has series and sorts by series_index', () => {
  list([book(9, 'finished')]);
  openFilters();
  expect(screen.queryByLabelText('Series')).toBeNull();
  cleanup();
  list([seriesBook(1, 'Vol 3', 3), seriesBook(2, 'Vol 1', 1), seriesBook(3, 'Vol 2 half', 1.5), seriesBook(4, 'Vol X unnumbered', null), seriesBook(5, 'Vol other', 1, 'Other')]);
  openFilters();
  pick('Series', 'Saga');
  expect(order()).toEqual(['Vol 1', 'Vol 2 half', 'Vol 3', 'Vol X unnumbered']);
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(screen.getByText('#1.5')).toBeTruthy();
});

test('tag filter narrows to books with that tag, and re-reads show a count', () => {
  list([
    { ...book(1, 'finished'), tags: ['cozy'], past_reads: [{ date_started: null, date_finished: '2024-01-01', rating: null }] },
    { ...book(2, 'finished'), tags: ['grim'] },
  ]);
  openFilters();
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(screen.getByText('re-read 1 times').className).toBe('sr-only');
  expect(screen.getByText('↻ 1').getAttribute('aria-hidden')).toBe('true');
  pick('Tag', 'cozy');
  expect(cell('Book 1', 'Author 1')).toBeTruthy();
  expect(cell('Book 2', 'Author 2')).toBeNull();
});

test('an initial filter from the detail sheet is applied, and a new key re-applies it', () => {
  const books = [{ ...book(1, 'finished'), tags: ['cozy'] }, { ...book(2, 'finished'), tags: ['grim'] }];
  const { rerender } = render(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} initialFilter={{ key: 1, tag: 'cozy' }} />);
  expect(cell('Book 2', 'Author 2')).toBeNull();
  expect(screen.getByText('1 of 2')).toBeTruthy();
  expect(dot()).toBeTruthy();
  rerender(<BookList books={books} onDelete={vi.fn()} onOpenDetail={vi.fn()} onAddBook={vi.fn()} initialFilter={{ key: 2, tag: 'grim' }} />);
  expect(cell('Book 1', 'Author 1')).toBeNull();
  expect(cell('Book 2', 'Author 2')).toBeTruthy();
});
