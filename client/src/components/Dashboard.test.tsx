import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('./AnimatedCounter', () => ({ default: ({ value }: { value: number }) => <span>{value}</span> }));
import Dashboard from './Dashboard';

afterEach(cleanup);
const props = { books: [], onSaveGoal: vi.fn(), onAddBook: vi.fn(), onBookClick: vi.fn(), onSaveProgress: vi.fn(), onFinishBook: vi.fn(),
  onOpenLibrary: vi.fn(), onOpenStats: vi.fn(), onOpenAccount: vi.fn() };

test('shows custom goal, validates edits, and saves a new goal', async () => {
  const onSaveGoal = vi.fn().mockResolvedValue(undefined);
  render(<Dashboard {...props} readingGoal={30} onSaveGoal={onSaveGoal} />);
  fireEvent.click(screen.getByRole('button', { name: /Goal: read 30 books this year/ }));
  const input = screen.getByLabelText('Yearly reading goal');
  fireEvent.change(input, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(onSaveGoal).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '42' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
  await waitFor(() => expect(onSaveGoal).toHaveBeenCalledWith(42));
});

test('the goal dialog renders at page level, so a transformed page container cannot trap it', () => {
  const { container } = render(<Dashboard {...props} readingGoal={30} />);
  fireEvent.click(screen.getByRole('button', { name: /Goal: read 30/ }));
  expect(document.querySelector('.modal-box')).toBeTruthy();
  expect(container.querySelector('.modal-box')).toBeNull();
});
