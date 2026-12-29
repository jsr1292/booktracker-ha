import { expect, test, vi } from 'vitest';
import type { Book } from '../types';
import { pagesByDay, weekOf, dayStreak, longestStreak, finishEstimate, type LogEntry } from './readingLog';

// The days below are Madrid's, whatever the machine's own time zone.
vi.stubEnv('TZ', 'Europe/Madrid');

const book = (fields: Partial<Book> = {}): Book => ({ id: 1, title: 'Book', status: 'reading', created_at: '', updated_at: '', pages: 200, current_page: 100, ...fields });
const row = (at: string, from_page: number | null, to_page: number, book_id = 1): LogEntry => ({ at, from_page, to_page, book_id });

test('local midnight puts a UTC evening entry on the next Madrid day', () => {
  expect([...pagesByDay([row('2026-12-28T23:10:00Z', 10, 25)], [book()])]).toEqual([['2026-12-29', 15]]);
});

test('week and streak cross the October clock change using calendar days', () => {
  const entries = Array.from({ length: 7 }, (_, i) => row(`2026-10-${String(19 + i).padStart(2, '0')}T12:00:00Z`, i * 10, (i + 1) * 10));
  const days = pagesByDay(entries, [book()]);
  expect(weekOf(days, '2026-10-25')).toEqual([10, 10, 10, 10, 10, 10, 10]);
  expect(dayStreak(days, '2026-10-25')).toBe(7);
  expect(longestStreak(days)).toBe(7);
});

test('going back removes previously counted pages, latest days first', () => {
  const days = pagesByDay([
    row('2026-12-26T12:00:00Z', 0, 20), row('2026-12-27T12:00:00Z', 20, 50),
    row('2026-12-28T12:00:00Z', 50, 35), row('2026-12-29T12:00:00Z', 35, 10),
  ], [book()]);
  expect([...days]).toEqual([['2026-12-26', 10]]);
});

test('null first page counts on start day but is a baseline later', () => {
  const first = row('2026-12-29T12:00:00Z', null, 30);
  expect([...pagesByDay([first], [book({ date_started: '2026-12-29' })])]).toEqual([['2026-12-29', 30]]);
  expect([...pagesByDay([first], [book({ date_started: '2026-12-15' })])]).toEqual([]);
  expect([...pagesByDay([first], [book()])]).toEqual([]);
});

test('a first page saved within two weeks of starting counts from the beginning', () => {
  const first = row('2026-12-29T12:00:00Z', null, 60);
  expect([...pagesByDay([first], [book({ date_started: '2026-12-27' })])]).toEqual([['2026-12-29', 60]]);
  expect([...pagesByDay([first], [book({ date_started: '2026-12-16' })])]).toEqual([['2026-12-29', 60]]);
});

test('reading a book again keeps the pages of the first read', () => {
  const again = book({ date_started: '2026-12-28', current_page: 15,
    past_reads: [{ date_started: '2026-11-02', date_finished: '2026-11-04', rating: null }] });
  expect([...pagesByDay([
    row('2026-11-02T12:00:00Z', null, 120), row('2026-11-04T12:00:00Z', 120, 200), row('2026-12-28T12:00:00Z', null, 15),
  ], [again])]).toEqual([['2026-11-02', 120], ['2026-11-04', 80], ['2026-12-28', 15]]);
});

test('entries of deleted books are excluded', () => {
  expect([...pagesByDay([row('2026-12-29T12:00:00Z', 0, 25, 99)], [book()])]).toEqual([]);
});

test('week is Monday first and streak may end yesterday', () => {
  const days = new Map([['2026-12-21', 3], ['2026-12-27', 4], ['2026-12-28', 5]]);
  expect(weekOf(days, '2026-12-29')).toEqual([5, 0, 0, 0, 0, 0, 0]);
  expect(dayStreak(days, '2026-12-29')).toBe(2);
  expect(longestStreak(days)).toBe(2);
});

test('estimate needs a reading book with pages left', () => {
  for (const fields of [{ status: 'finished' as const }, { pages: null }, { current_page: null }, { current_page: 200 }]) {
    expect(finishEstimate(book(fields), [], '2026-12-29')).toBeNull();
  }
});

test('estimate uses a recent window after three days, including today', () => {
  expect(finishEstimate(book({ current_page: 50 }), [row('2026-12-27T12:00:00Z', 20, 50)], '2026-12-29'))
    .toEqual({ perDay: 10, date: '2027-01-13' });
});

test('a log too young to tell leaves the estimate to the start date', () => {
  const young = [row('2026-12-28T12:00:00Z', 80, 100)];
  expect(finishEstimate(book(), young, '2026-12-29')).toBeNull();
  expect(finishEstimate(book({ date_started: '2026-12-10' }), young, '2026-12-29')).toEqual({ perDay: 5, date: '2027-01-18' });
});

test('days since a recent start count even when the first page came later', () => {
  expect(finishEstimate(book({ current_page: 60, date_started: '2026-12-26' }), [row('2026-12-28T12:00:00Z', null, 60)], '2026-12-29'))
    .toEqual({ perDay: 15, date: '2027-01-08' });
});

test('an earlier read of the same book does not slow down the estimate', () => {
  expect(finishEstimate(book({ current_page: 60, date_started: '2026-12-27' }), [
    row('2026-10-01T12:00:00Z', 0, 200), row('2026-12-27T12:00:00Z', null, 20), row('2026-12-29T12:00:00Z', 20, 60),
  ], '2026-12-29')).toEqual({ perDay: 20, date: '2027-01-05' });
});

test('older entries make the window a full fourteen days', () => {
  expect(finishEstimate(book({ current_page: 100 }), [row('2026-12-14T12:00:00Z', 0, 20), row('2026-12-20T12:00:00Z', 20, 30), row('2026-12-29T12:00:00Z', 30, 48)], '2026-12-29'))
    .toEqual({ perDay: 2, date: '2027-02-17' });
});

test('an existing but stalled log has no estimate', () => {
  expect(finishEstimate(book({ date_started: '2026-10-01' }), [row('2026-12-01T12:00:00Z', 0, 100)], '2026-12-29')).toBeNull();
});

test('without log, start-date pace works after two days and crosses year end', () => {
  expect(finishEstimate(book({ current_page: 30, date_started: '2026-12-27' }), [], '2026-12-29'))
    .toEqual({ perDay: 10, date: '2027-01-15' });
  expect(finishEstimate(book({ date_started: '2026-12-28' }), [], '2026-12-29')).toBeNull();
  expect(finishEstimate(book(), [], '2026-12-29')).toBeNull();
});

test('estimate rejects pace below one page a day and more than a year left', () => {
  expect(finishEstimate(book({ current_page: 10, date_started: '2026-01-01' }), [], '2026-12-29')).toBeNull();
  expect(finishEstimate(book({ pages: 4000, current_page: 30, date_started: '2026-12-27' }), [], '2026-12-29')).toBeNull();
});

test('a book started days before the log began is judged by all its pages, not only the logged ones', () => {
  expect(finishEstimate(book({ pages: 400, current_page: 170, date_started: '2026-12-24' }), [row('2026-12-29T12:00:00Z', 150, 170)], '2026-12-29'))
    .toEqual({ perDay: 28, date: '2027-01-07' });
});

test('the first days back after a long pause give no estimate, then only the days since count', () => {
  const paused = book({ pages: 300, current_page: 130, date_started: '2026-10-20' });
  const before = [row('2026-11-18T12:00:00Z', 60, 80), row('2026-11-20T12:00:00Z', 80, 100)];
  expect(finishEstimate(paused, [...before, row('2026-12-29T12:00:00Z', 100, 130)], '2026-12-29')).toBeNull();
  expect(finishEstimate(paused, [...before, row('2026-12-27T12:00:00Z', 100, 115), row('2026-12-29T12:00:00Z', 115, 130)], '2026-12-29'))
    .toEqual({ perDay: 10, date: '2027-01-15' });
});
