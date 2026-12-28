import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('./AnimatedCounter', () => ({ default: ({ value }: { value: number }) => <span>{value}</span> }));
import Stats from './Stats';
import type { Book } from '../types';

afterEach(cleanup);
const book = { id: 1, title: 'A', author: 'B', status: 'planned', created_at: '', updated_at: '' } as Book;
const stats = { total_pages: 0, total_finished: 0, achievements: [], reading_streak: 0, books_per_month: [], genre_distribution: [] } as any;
const props = { stats, books: [book], readingGoal: 12, onBookClick: vi.fn(), onOpenYearReview: vi.fn(), onOpenAccount: vi.fn(), onAddBook: vi.fn() };

test('View charts opens Analytics', async () => {
  render(<Stats {...props} />);
  const button = screen.getByRole('button', { name: 'View charts →' });
  expect(button.getAttribute('style')).toContain('min-height: 44px');
  fireEvent.click(button);
  expect(await screen.findByText('Analytics')).toBeTruthy();
});

test('the charts dialog renders at page level, so a transformed page container cannot trap it', async () => {
  const { container } = render(<Stats {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'View charts →' }));
  await waitFor(() => expect(document.querySelector('.modal-box')).toBeTruthy());
  expect(container.querySelector('.modal-box')).toBeNull();
});

test('an empty library offers to add the first book', () => {
  render(<Stats {...props} books={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add your first book' }));
  expect(props.onAddBook).toHaveBeenCalled();
});
