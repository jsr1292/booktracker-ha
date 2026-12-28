import { createElement } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';
import ReadingTimeline from '../components/ReadingTimeline';
import Dashboard from '../components/Dashboard';
vi.mock('../components/AnimatedCounter', () => ({ default: ({ value }: { value: number }) => String(value) }));
afterEach(cleanup);
const year = new Date().getFullYear();
const book: Book = { id: 1, title: 'Three reads', status: 'finished', created_at: '', updated_at: '',
  date_finished: `${year}-03-03`, past_reads: [
    { date_started: null, date_finished: `${year}-01-02`, rating: 1 },
    { date_started: `${year}-02-02`, date_finished: `${year}-02-02`, rating: 2 },
  ] };
test('timeline lists each completed read under its month and marks subsequent reads', () => {
  render(createElement(ReadingTimeline, { books: [book] }));
  expect(screen.getAllByText('Three reads')).toHaveLength(3);
  expect(screen.getByText(`January ${year}`)).toBeTruthy();
  expect(screen.getByText(`February ${year}`)).toBeTruthy();
  expect(screen.getByText(`March ${year}`)).toBeTruthy();
  expect(screen.getAllByText('Re-read')).toHaveLength(2);
});
test('Home annual goal includes history when a book is being re-read', () => {
  render(createElement(Dashboard, { books: [{ ...book, status: 'reading', date_finished: null }], readingGoal: 12,
    onSaveGoal: vi.fn(), onAddBook: vi.fn(), onBookClick: vi.fn(), onSaveProgress: vi.fn(), onFinishBook: vi.fn(),
    onOpenLibrary: vi.fn(), onOpenStats: vi.fn(), onOpenAccount: vi.fn() }));
  expect(screen.getByRole('button', { name: '2 of 12 books' })).toBeTruthy();
});
