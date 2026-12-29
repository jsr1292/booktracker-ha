import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import ReadingWeek, { ReadingDaysSheet } from './ReadingWeek';

beforeEach(() => { vi.stubEnv('TZ', 'Europe/Madrid'); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-29T12:00:00Z')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); });

test('an empty log keeps the heading and invitation', () => {
  render(<ReadingWeek days={new Map()} today="2026-12-29" />);
  expect(screen.getByRole('heading', { name: 'This week' })).toBeTruthy();
  expect(screen.getByText('Move the page slider as you read, and your week shows up here.')).toBeTruthy();
});

test('one page, one day, several pages, and tapping a day twice', () => {
  const { rerender } = render(<ReadingWeek days={new Map([['2026-12-29', 1]])} today="2026-12-29" />);
  expect(screen.getByText('1 page')).toBeTruthy();
  expect(screen.queryByText(/day in a row/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tuesday, 1 page' }));
  expect(screen.getByText('Tuesday · 1 page')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Tuesday, 1 page' }));
  expect(screen.getByText('1 page')).toBeTruthy();
  rerender(<ReadingWeek days={new Map([['2026-12-28', 30], ['2026-12-29', 5]])} today="2026-12-29" />);
  expect(screen.getByText('35 pages · 2 days in a row')).toBeTruthy();
});

test('days still to come are faint and cannot be picked', () => {
  const { container } = render(<ReadingWeek days={new Map([['2026-12-29', 5]])} today="2026-12-29" />);
  expect(screen.queryByRole('button', { name: /Wednesday/ })).toBeNull();
  expect(container.querySelectorAll('.rw-bars__day.is-future')).toHaveLength(5);
});

test('the reading days sheet has a longest streak and newest-first week list', () => {
  const days = new Map([['2026-12-22', 30], ['2026-12-23', 20], ['2026-12-24', 34],
    ['2026-12-28', 1], ['2026-12-29', 5]]);
  render(<ReadingDaysSheet open onClose={vi.fn()} days={days} today="2026-12-29" />);
  const sheet = screen.getByRole('dialog', { name: 'Reading days' });
  expect(within(sheet).getByText('Longest streak: 3 days')).toBeTruthy();
  const weeks = within(sheet).getByRole('list', { name: 'Weeks' });
  const rows = within(weeks).getAllByRole('listitem');
  expect(rows[0].textContent).toContain('28 December – 3 January');
  expect(rows[0].textContent).toContain('6 pages');
  expect(rows[1].textContent).toContain('21 – 27 December');
  expect(rows[1].textContent).toContain('84 pages');
  expect(rows).toHaveLength(2); // no rows for the weeks before the log began
  expect(within(sheet).getByRole('img', { name: /last 12 weeks/i })).toBeTruthy();
  expect(sheet.querySelectorAll('.rw-grid__day')).toHaveLength(84);
  expect(sheet.querySelectorAll('.rw-grid__day.is-today')).toHaveLength(1);
});

test('the sheet says how to begin when nothing is logged yet', () => {
  render(<ReadingDaysSheet open onClose={vi.fn()} days={new Map()} today="2026-12-29" />);
  const sheet = screen.getByRole('dialog', { name: 'Reading days' });
  expect(within(sheet).getByText('Move the page slider as you read, and your days show up here.')).toBeTruthy();
  expect(within(sheet).queryByText(/Longest streak/)).toBeNull();
  expect(within(sheet).queryByRole('list')).toBeNull();
});

test('a week without reading keeps its row once the log has begun', () => {
  render(<ReadingDaysSheet open onClose={vi.fn()} days={new Map([['2026-12-10', 30], ['2026-12-29', 5]])} today="2026-12-29" />);
  const rows = within(screen.getByRole('list', { name: 'Weeks' })).getAllByRole('listitem');
  expect(rows.map(row => row.textContent)).toEqual([
    '28 December – 3 January5 pages', '21 – 27 December0 pages', '14 – 20 December0 pages', '7 – 13 December30 pages']);
});
