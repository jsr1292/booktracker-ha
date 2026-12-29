import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Book } from '../types';
import FinishEstimate from './FinishEstimate';

const book = (patch: Partial<Book> = {}): Book => ({ id: 1, title: 'Book', status: 'reading', pages: 300,
  current_page: 100, date_started: '2026-12-01', created_at: '', updated_at: '', ...patch });

beforeEach(() => { vi.stubEnv('TZ', 'Europe/Madrid'); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-29T12:00:00Z')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); });

test('one page a day says page, and a date after New Year needs no year', () => {
  render(<FinishEstimate book={book({ pages: 130, current_page: 100, date_started: '2026-09-21' })} log={[]} today="2026-12-29" />);
  expect(screen.getByText('About 1 page a day · finish around 28 January')).toBeTruthy();
});

test('several pages and tomorrow use the short wording', () => {
  render(<FinishEstimate book={book({ pages: 105, current_page: 100, date_started: '2026-12-19' })} log={[]} today="2026-12-29" />);
  expect(screen.getByText('About 9 pages a day · finish tomorrow')).toBeTruthy();
});

test('no estimate renders no line', () => {
  const { container } = render(<FinishEstimate book={book({ current_page: null })} log={[]} today="2026-12-29" />);
  expect(container.textContent).toBe('');
});
