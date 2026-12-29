import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';
import type { CoverSearchState } from '../lib/useMissingCovers';
import CoverSearchSheet from './CoverSearchSheet';

const book = (id: number, title: string): Book => ({ id, title, author: 'Writer', status: 'planned', created_at: '', updated_at: '' });
const report = { found: [book(1, 'Found')], none: [book(2, 'No image')], unanswered: [book(3, 'Could not check')], stopped: false };
const callbacks = { onClose: vi.fn(), onStop: vi.fn(), onRetry: vi.fn(), onBook: vi.fn() };
const running = (phase: 'checking' | 'searching'): CoverSearchState => ({ phase, done: 3, total: 12, found: 2 });
const status = () => screen.getByRole('status').textContent;
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test('progress has one line read aloud, a progressbar, and Stop', () => {
  const { rerender } = render(<CoverSearchSheet open state={running('checking')} {...callbacks} />);
  const dialog = screen.getByRole('dialog', { name: 'Missing covers' });
  expect(status()).toBe('Checking your covers');
  expect(within(dialog).getByText('3 of 12')).toBeTruthy();
  expect(within(dialog).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('3');
  expect(within(dialog).getByText('You can close this. It carries on while the app is open.')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));
  expect(callbacks.onStop).toHaveBeenCalledOnce();
  rerender(<CoverSearchSheet open state={running('searching')} {...callbacks} />);
  expect(status()).toBe('Looking for covers');
  expect(within(dialog).getByText('3 of 12 books · 2 found')).toBeTruthy();
});

test('finished lists books, opens one, and offers retry for unanswered books', () => {
  render(<CoverSearchSheet open state={{ phase: 'finished', report }} {...callbacks} />);
  const dialog = screen.getByRole('dialog', { name: 'Missing covers' });
  expect(status()).toBe('Found a cover for 1 of 3 books.');
  expect(within(dialog).getByText('No cover found')).toBeTruthy();
  expect(within(dialog).getByText("Couldn't check")).toBeTruthy();
  expect(within(dialog).getByText("A source didn't answer. Try again later.")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: /No image/ }));
  expect(callbacks.onBook).toHaveBeenCalledWith(report.none[0]);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
  expect(callbacks.onRetry).toHaveBeenCalledOnce();
});

test.each([
  [{ phase: 'finished', report: { ...report, found: [], none: [], unanswered: [] } }, 'Every book has a cover.', null],
  [{ phase: 'finished', report: { ...report, none: [], unanswered: [] } }, 'Found a cover for 1 of 1 book.', null],
  [{ phase: 'finished', report: { ...report, found: [book(1, 'One'), book(4, 'Two')] } }, 'Found covers for 2 of 4 books.', 'Try again'],
  [{ phase: 'finished', report: { ...report, found: [], unanswered: [] } }, 'No new covers found.', null],
  [{ phase: 'stopped', report }, 'Stopped. Found 1 cover.', 'Start again'],
  [{ phase: 'offline' }, "You're offline. Connect and try again.", 'Try again'],
] satisfies [CoverSearchState, string, string | null][])('%o says "%s"', (state, text, retry) => {
  render(<CoverSearchSheet open state={state} {...callbacks} />);
  expect(status()).toBe(text);
  expect(screen.queryByRole('button', { name: /again/ })?.textContent ?? null).toBe(retry);
  expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
});
