import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Book } from '../types';
import YearInReview from './YearInReview';
import { computeYearReview, yearsWithReads } from '../lib/yearReview';

vi.mock('./AnimatedCounter', () => ({ default: ({ value }: { value: number }) => <span>{value}</span> }));

afterEach(cleanup);

const b = (o: Partial<Book> & { title: string }): Book => ({ status: 'finished', created_at: '', updated_at: '', ...o });
const books: Book[] = [
  b({ id: 1, title: 'Dune', author: 'Herbert', genre: 'Sci-fi', pages: 600, rating: 5, format: 'paper', date_started: '2026-01-01', date_finished: '2026-01-20' }),
  b({ id: 2, title: 'Emma', author: 'Austen', genre: 'Classic', pages: 300, rating: 4, format: 'ebook', date_started: '2026-02-10', date_finished: '2026-02-12' }),
  // re-read: first read in 2025, second in 2026
  b({ id: 3, title: 'Persuasion', author: 'Austen', genre: 'Classic', pages: 250, rating: 5, format: 'audio', date_started: '2026-03-01', date_finished: '2026-03-05',
    past_reads: [{ date_started: null, date_finished: '2025-06-01', rating: 3 }] }),
  b({ id: 4, title: 'Pamphlet', author: 'Anon', genre: 'Classic', pages: null, rating: null, date_finished: '2026-12-01' }),
  b({ id: 5, title: 'Reading now', status: 'reading', pages: 400 }),
  b({ id: 6, title: 'Old', pages: 100, date_finished: '2024-05-05' }),
];

test('computes the numbers for a year, counting re-reads and tolerating missing pages', () => {
  const r = computeYearReview(books, 2026);
  expect(r.readsCount).toBe(4);
  expect(r.pages).toBe(1150);
  expect(r.months[0]).toBe(1);
  expect(r.months[1]).toBe(1);
  expect(r.months[2]).toBe(1);
  expect(r.months[11]).toBe(1);
  expect(r.longest?.book.title).toBe('Dune');
  expect(r.shortest?.book.title).toBe('Persuasion');
  expect(r.fastest?.book.title).toBe('Emma');
  expect(r.fastest?.days).toBe(2);
  expect(r.topRated.map(x => x.book.title)).toEqual(['Dune', 'Persuasion', 'Emma']);
  expect(r.favouriteGenre).toEqual({ name: 'Classic', count: 3 });
  expect(r.favouriteAuthor).toEqual({ name: 'Austen', count: 2 });
  expect(r.formats).toEqual([{ format: 'paper', count: 1 }, { format: 'ebook', count: 1 }, { format: 'audio', count: 1 }]);
  expect(r.rereads).toBe(1); // Persuasion's 2026 read is its second
  expect(r.first?.book.title).toBe('Dune');
  expect(r.last?.book.title).toBe('Pamphlet');
});

test('a re-read finished in the year counts as a re-read there, and the original counts in its own year', () => {
  const r = computeYearReview(books, 2025);
  expect(r.readsCount).toBe(1);
  expect(r.rereads).toBe(0);
  expect(r.topRated[0].rating).toBe(3);
});

test('re-read flag and ratings come from the right read', () => {
  const lib = [b({ id: 9, title: 'Loop', rating: 5, date_finished: '2026-04-01', past_reads: [{ date_started: null, date_finished: '2026-01-01', rating: 2 }] })];
  const r = computeYearReview(lib, 2026);
  expect(r.readsCount).toBe(2);
  expect(r.rereads).toBe(1);
});

test('empty year and year list', () => {
  expect(computeYearReview(books, 2020).readsCount).toBe(0);
  expect(yearsWithReads(books)).toEqual([2026, 2025, 2024]);
  expect(yearsWithReads([])).toEqual([]);
});

test('renders numbers, switches year, shows empty state and closes', () => {
  const onClose = vi.fn();
  render(<YearInReview books={books} initialYear={2026} onClose={onClose} />);
  expect(screen.getByTestId('yir-reads').textContent).toBe('4');
  expect(screen.getByTestId('yir-pages').textContent).toBe('1,150');
  fireEvent.click(screen.getByRole('button', { name: '2024' }));
  expect(screen.getByTestId('yir-reads').textContent).toBe('1');
  fireEvent.click(screen.getByRole('button', { name: /back/i }));
  expect(onClose).toHaveBeenCalled();
  cleanup();
  render(<YearInReview books={[]} onClose={onClose} />);
  expect(screen.getByText('No finished books yet')).toBeTruthy();
});


test.each(['Escape', 'Back'])('moves focus into review and returns to the Stats card after %s', async action => {
  const { useState } = await import('react');
  const { default: Stats } = await import('./Stats');
  function Screen() {
    const [year, setYear] = useState<number | null>(null);
    return <><Stats stats={null} books={books} readingGoal={12} onAddBook={vi.fn()} onBookClick={vi.fn()} onOpenAccount={vi.fn()} onOpenYearReview={setYear} />
      {year !== null && <YearInReview books={books} initialYear={year} onClose={() => setYear(null)} />}</>;
  }
  render(<Screen />);
  const card = screen.getByRole('button', { name: 'Year in review' });
  // Pointer activation need not focus buttons (e.g. Safari).
  fireEvent.click(card);
  const back = screen.getByRole('button', { name: /back/i });
  expect(document.activeElement).toBe(back);
  if (action === 'Escape') fireEvent.keyDown(back, { key: 'Escape' });
  else fireEvent.click(back);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(card);
});

test('Back closes the review', () => {
  const close = vi.fn();
  render(<YearInReview books={[]} onClose={close} />);
  act(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: { overlay: 0 } })); });
  expect(close).toHaveBeenCalledOnce();
});
