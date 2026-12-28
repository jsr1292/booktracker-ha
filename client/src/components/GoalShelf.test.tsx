import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import GoalShelf from './GoalShelf';
import type { Book } from '../types';
afterEach(cleanup);
const book = (id: number, extra: Partial<Book> = {}): Book => ({ id, title: `Book ${id}`, status: 'finished', created_at: '', updated_at: '', date_finished: `2026-01-${String(id).padStart(2, '0')}`, cover_url: `https://example.com/${id}.jpg`, ...extra });
test.each([1, 12, 13, 24])('an empty goal of %i gets one slot per book', goal => {
  const { container } = render(<GoalShelf books={[]} year={2026} goal={goal}/>);
  expect(container.querySelectorAll('.goal-shelf__empty')).toHaveLength(goal);
  expect(screen.getByRole('img', { name: `0 of ${goal} books in 2026` })).toBeTruthy();
});
test('sorts finished reads, includes rereads, and excludes other years', () => {
  const { container } = render(<GoalShelf books={[book(3), book(2, { past_reads: [{ date_started: null, date_finished: '2026-01-01', rating: null }] }), book(4, { date_finished: '2025-01-01' })]} year={2026} goal={12}/>);
  expect([...container.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual(['https://example.com/2.jpg', 'https://example.com/2.jpg', 'https://example.com/3.jpg']);
  expect(container.querySelectorAll('.goal-shelf__empty')).toHaveLength(9);
});
test.each([12, 25, 100])('overflow at goal %i retains only the latest covers', goal => {
  const books = Array.from({ length: 30 }, (_, i) => book(i + 1));
  const { container } = render(<GoalShelf books={books} year={2026} goal={goal}/>);
  const images = container.querySelectorAll('img'); expect(images).toHaveLength(goal > 24 ? 12 : 24);
  expect(images[0].getAttribute('src')).toBe(`https://example.com/${goal > 24 ? 19 : 7}.jpg`);
  expect(container.querySelectorAll('.goal-shelf__empty')).toHaveLength(0);
  if (goal > 24) expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(String(Math.min(goal, 30)));
  else expect(screen.queryByRole('progressbar')).toBeNull();
});
