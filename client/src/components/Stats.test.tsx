import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import Stats from './Stats';
import type { Book } from '../types';

beforeEach(() => { vi.stubEnv('TZ', 'Europe/Madrid'); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-15T12:00:00Z')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); });

const make = (over: Partial<Book>) => ({ id: 1, title: 'A', author: 'B', status: 'finished', created_at: '', updated_at: '', ...over }) as Book;
const award = (name: string, progress: number, target: number, unlocked = false, category = '📚 Books') =>
  ({ id: name, name, description: `${name} description`, category, progress, target, unlocked, unlocked_at: null, unit: 'books' });
const stats = {
  total_pages: 0, total_finished: 0, current_streak: 3, reading_streak: 3, books_per_month: [], genre_distribution: [{ genre: 'Fantasy', count: 2 }],
  achievements: [award('Done', 1, 1, true), award('Far', 1, 10), award('Near', 9, 10), award('Middle', 1, 2), award('Pager', 0, 5, false, '📄 Pages')],
} as any;
const reread = make({ id: 1, title: 'Twice', date_finished: '2026-03-20', date_started: '2026-03-11', pages: 200, rating: 5,
  past_reads: [{ date_started: null, date_finished: '2026-01-05', rating: 4 }] });
const noPages = make({ id: 2, title: 'No pages', date_finished: '2026-03-02', rating: null });
const props = { stats, books: [reread, noPages], log: [], readingGoal: 12, onBookClick: vi.fn(), onOpenYearReview: vi.fn(), onOpenAccount: vi.fn(), onAddBook: vi.fn() };

test('the title and numbers are for this year, counting a re-read in the month it was finished', () => {
  render(<Stats {...props} />);
  expect(screen.getByRole('heading', { level: 1, name: '2026' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^3\s*of 12 books$/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^400\s*pages$/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^4\.5\s*avg rating$/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'January, 200 pages' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'March, 200 pages' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'February, 0 pages' })).toBeTruthy();
});

test('a bar shows its value when tapped or focused, and months still to come have none', () => {
  const { container } = render(<Stats {...props} />);
  const readout = () => container.querySelector('.st-months .st-readout')!.textContent;
  fireEvent.click(screen.getByRole('button', { name: 'February, 0 pages' }));
  expect(readout()).toBe('February, 0 pages');
  fireEvent.focus(screen.getByRole('button', { name: 'March, 200 pages' }));
  expect(readout()).toBe('March, 200 pages');
  expect(screen.queryByRole('button', { name: /^November/ })).toBeNull();
});

test('reading days row shows zero, one and five days and opens its sheet above Pace', () => {
  const { rerender } = render(<Stats {...props} log={[]} />);
  expect(screen.getByRole('button', { name: 'Reading days —' })).toBeTruthy();
  rerender(<Stats {...props} log={[{ book_id: 1, from_page: 0, to_page: 3, at: '2026-10-15T10:00:00Z' }]} />);
  expect(screen.getByRole('button', { name: 'Reading days 1 day' })).toBeTruthy();
  const log = [11, 12, 13, 14, 15].map(day => ({ book_id: 1, from_page: day - 11, to_page: day - 10, at: `2026-10-${day}T10:00:00Z` }));
  rerender(<Stats {...props} log={log} />);
  const row = screen.getByRole('button', { name: 'Reading days 5 days' });
  expect(row.compareDocumentPosition(screen.getByRole('button', { name: /^Pace/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(row);
  expect(screen.getByRole('dialog', { name: 'Reading days' })).toBeTruthy();
});

test('an empty log still renders Stats', () => {
  render(<Stats {...props} log={[]} />);
  expect(screen.getByRole('heading', { name: 'This week' })).toBeTruthy();
  expect(screen.getByText('Move the page slider as you read, and your week shows up here.')).toBeTruthy();
});

test('without reads this year the latest year that has some is shown', () => {
  render(<Stats {...props} books={[make({ date_finished: '2024-05-01', pages: 120 })]} />);
  expect(screen.getByRole('heading', { level: 1, name: '2024' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^1\s*of 12 books$/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'December, 0 pages' })).toBeTruthy();
});

test('books but nothing finished shows this year and where finished books will appear', () => {
  render(<Stats {...props} books={[make({ status: 'planned' })]} />);
  expect(screen.getByRole('heading', { level: 1, name: '2026' })).toBeTruthy();
  expect(screen.getByText('Books you finish show up here.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Year in review' })).toBeNull();
});

test.each([
  [/of 12 books/, 'Finished books'], [/^400\s*pages$/, 'Pages'], [/avg rating/, 'Ratings'], [/^Pace/, 'Reading pace'], [/^Streak/, 'Reading streak'],
])('%s opens its detail sheet', (name, title) => {
  render(<Stats {...props} />);
  fireEvent.click(screen.getByRole('button', { name: name as RegExp }));
  expect(screen.getByRole('dialog', { name: title as string })).toBeTruthy();
});

test('the pace row agrees with the pace sheet', () => {
  render(<Stats {...props} />);
  const row = screen.getByRole('button', { name: /^Pace/ });
  expect(row.textContent).toContain('22 pages a day');
  fireEvent.click(row);
  expect(within(screen.getByRole('dialog')).getAllByText('22 pages a day').length).toBeGreaterThan(0);
});

test('Year in review opens for the year shown', () => {
  render(<Stats {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Year in review' }));
  expect(props.onOpenYearReview).toHaveBeenCalledWith(2026);
});

test('Awards opens at page level with the count, the two closest, then every category', async () => {
  const { container } = render(<Stats {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /^Awards\s*1 of 5/ }));
  const dialog = screen.getByRole('dialog', { name: 'Awards' });
  expect(container.contains(dialog)).toBe(false);
  const closest = await within(dialog).findByRole('list', { name: 'Closest to unlocking' });
  expect([...closest.querySelectorAll('.st-award__name')].map(n => n.textContent)).toEqual(['Near', 'Middle']);
  const books = within(dialog).getByRole('button', { name: /^Books\s*1\/4/ });
  expect(within(dialog).queryByText('Far')).toBeNull();
  fireEvent.click(books);
  expect(within(dialog).getByText('Far')).toBeTruthy();
  expect(within(dialog).getByText('1/10 books')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: /^Pages\s*0\/1/ }));
  expect(within(dialog).getByText('Pager')).toBeTruthy();
});

test('All charts opens at page level, so a transformed page container cannot trap it', async () => {
  const { container } = render(<Stats {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'All charts' }));
  const dialog = screen.getByRole('dialog', { name: 'All charts' });
  expect(container.contains(dialog)).toBe(false);
  expect(await within(dialog).findByText('Genres')).toBeTruthy();
});

test('the last finished books open the book, and See all opens the timeline', async () => {
  render(<Stats {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /No pages/ }));
  expect(props.onBookClick).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
  fireEvent.click(screen.getByRole('button', { name: 'See all' }));
  const dialog = screen.getByRole('dialog', { name: 'Timeline' });
  expect(await within(dialog).findByText('January 2026')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: /No pages/ }));
  expect(props.onBookClick).toHaveBeenCalledTimes(2);
});

test('an empty library offers to add the first book', () => {
  render(<Stats {...props} books={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add your first book' }));
  expect(props.onAddBook).toHaveBeenCalled();
});

test('without a log to show (signed out, or no answer yet) the week and the reading days are left out', () => {
  render(<Stats {...props} log={null} />);
  expect(screen.queryByRole('heading', { name: 'This week' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Reading days/ })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Pages by month' })).toBeTruthy();
});
