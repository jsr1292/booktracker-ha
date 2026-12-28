import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../lib/db', () => ({ getBooks: vi.fn().mockResolvedValue([]) }));
vi.mock('../lib/openLibrary', () => ({
  fetchWorkDetails: vi.fn().mockResolvedValue({ genre: 'Fantasy', description: 'A description' }),
  fetchTrending: vi.fn().mockResolvedValue([]),
  fetchSubject: vi.fn().mockResolvedValue({ works: [] }),
  searchOpenLibrary: vi.fn().mockResolvedValue([{ key: '/works/OL1W', title: 'A Unique Result', author: 'Writer', coverUrl: null, pages: null, genre: null, rating: null, description: null, year: null, language: null }]),
  searchByGenre: vi.fn().mockResolvedValue([]),
  searchByAuthor: vi.fn().mockResolvedValue([]),
}));

import Recommendations from './Recommendations';
import { fetchSubject, fetchWorkDetails, searchOpenLibrary } from '../lib/openLibrary';
import { getBooks } from '../lib/db';

afterEach(cleanup);

async function search() {
  fireEvent.change(screen.getByPlaceholderText('Search any book or author...'), { target: { value: 'unique' } });
  await screen.findByRole('button', { name: 'A Unique Result, Writer' });
}

test('heart quick adds a planned book once with work details', async () => {
  const onQuickAdd = vi.fn().mockResolvedValue(undefined);
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={onQuickAdd} />);
  await search();
  fireEvent.click(screen.getByRole('button', { name: /Add A Unique Result to library/ }));
  await waitFor(() => expect(onQuickAdd).toHaveBeenCalledWith(expect.objectContaining({ status: 'planned', openlibrary_key: '/works/OL1W', genre: 'Fantasy', description: 'A description' })));
  expect(await screen.findByRole('button', { name: /A Unique Result already in library/ })).toBeTruthy();
});

test('matching title and author fills the heart and prevents adding', async () => {
  const onQuickAdd = vi.fn();
  render(<Recommendations books={[{ id: 1, title: ' a unique result ', author: 'WRITER' } as any]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={onQuickAdd} />);
  await search();
  fireEvent.click(screen.getByRole('button', { name: /already in library/ }));
  expect(onQuickAdd).not.toHaveBeenCalled();
});

test('double tap creates one book even while details are pending', async () => {
  const onQuickAdd = vi.fn().mockResolvedValue(undefined);
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={onQuickAdd} />);
  await search();
  const heart = screen.getByRole('button', { name: /Add A Unique Result to library/ });
  fireEvent.click(heart);
  fireEvent.click(heart);
  await waitFor(() => expect(onQuickAdd).toHaveBeenCalledTimes(1));
});

test('details failure still adds the book', async () => {
  vi.mocked(fetchWorkDetails).mockRejectedValueOnce(new Error('details unavailable'));
  const onQuickAdd = vi.fn().mockResolvedValue(undefined);
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={onQuickAdd} />);
  await search();
  fireEvent.click(screen.getByRole('button', { name: /Add A Unique Result to library/ }));
  expect(await screen.findByRole('button', { name: /A Unique Result already in library/ })).toBeTruthy();
  expect(onQuickAdd).toHaveBeenCalledWith(expect.objectContaining({ status: 'planned', openlibrary_key: '/works/OL1W' }));
});

test('add failure leaves heart empty with an error', async () => {
  const onQuickAdd = vi.fn().mockRejectedValueOnce(new Error('Save failed'));
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={onQuickAdd} />);
  await search();
  fireEvent.click(screen.getByRole('button', { name: /Add A Unique Result to library/ }));
  expect(await screen.findByText('Save failed')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Add A Unique Result to library/ })).toBeTruthy();
  expect(onQuickAdd).toHaveBeenCalledWith(expect.objectContaining({ status: 'planned', openlibrary_key: '/works/OL1W' }));
});

test('search results appear on the active Trending tab', async () => {
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText('Search any book or author...'), { target: { value: 'unique' } });
  expect(await screen.findByRole('button', { name: 'A Unique Result, Writer' })).toBeTruthy();
});

test('Discover form add carries the work key', async () => {
  const onAddBook = vi.fn();
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={onAddBook} onQuickAdd={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText('Search any book or author...'), { target: { value: 'unique' } });
  fireEvent.click(await screen.findByRole('button', { name: 'A Unique Result, Writer' }));
  fireEvent.click(screen.getByRole('button', { name: /Add to Library/ }));
  expect(onAddBook).toHaveBeenCalledWith(expect.objectContaining({ openlibrary_key: '/works/OL1W' }));
});

test('the old wishlist key is cleared', () => {
  const removeItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem });
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={vi.fn()} />);
  expect(removeItem).toHaveBeenCalledWith('wishlist');
  vi.unstubAllGlobals();
});

test('the tabs say which one is open', () => {
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Trending' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
  expect(screen.getByRole('button', { name: 'Browse' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'Fantasy' }).getAttribute('aria-pressed')).toBe('false');
});

test('a failed search says so, does not claim 0 results, and Retry searches again', async () => {
  vi.mocked(searchOpenLibrary).mockRejectedValueOnce(new Error('timeout'));
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText('Search any book or author...'), { target: { value: 'unique' } });
  expect(screen.queryByText(/results? for/)).toBeNull();
  expect(await screen.findByText('Could not search Open Library.')).toBeTruthy();
  expect(screen.queryByText(/results? for/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'A Unique Result, Writer' })).toBeTruthy();
  expect(screen.queryByText('Could not search Open Library.')).toBeNull();
  expect(screen.getByText('1 result for "unique"')).toBeTruthy();
});

test('each tab shows only its own loading error', async () => {
  vi.mocked(getBooks).mockResolvedValueOnce([{ id: 1, title: 'Read', author: 'Writer', genre: 'Fantasy', rating: 5, status: 'finished' } as any]);
  vi.mocked(fetchSubject).mockRejectedValueOnce(new Error('timeout'));
  render(<Recommendations books={[]} onOpenAccount={vi.fn()} onAddBook={vi.fn()} onQuickAdd={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
  expect(await screen.findByText('Could not load Fiction books.')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'For you' }));
  expect(await screen.findByText('Could not load recommendations.')).toBeTruthy();
  expect(screen.queryByText(/0 recommendations/)).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
});
