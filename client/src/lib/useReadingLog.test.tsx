import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Book } from '../types';
import type { LogEntry } from './readingLog';
import useReadingLog from './useReadingLog';

const auth = vi.hoisted(() => ({ loggedIn: true, fetchReadingLog: vi.fn() }));
vi.mock('./auth', () => ({ isLoggedIn: () => auth.loggedIn, fetchReadingLog: auth.fetchReadingLog }));
const book = (current_page: number, notes = ''): Book => ({ id: 1, title: 'Book', status: 'reading', pages: 200, current_page, notes, created_at: '', updated_at: '' });
const entry: LogEntry = { book_id: 1, from_page: 10, to_page: 20, at: '2026-12-29T12:00:00Z' };

function storage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); }, get length() { return items.size; } };
}

beforeEach(() => { vi.stubGlobal('localStorage', storage()); auth.loggedIn = true; auth.fetchReadingLog.mockReset(); });

test('fetches when enabled, then only for a changed page, status or book set', async () => {
  auth.fetchReadingLog.mockResolvedValue([entry]);
  const { result, rerender } = renderHook(({ books, enabled }) => useReadingLog(books, enabled), { initialProps: { books: [book(20)], enabled: false } });
  expect(auth.fetchReadingLog).not.toHaveBeenCalled();
  rerender({ books: [book(20)], enabled: true });
  await waitFor(() => expect(result.current).toEqual([entry]));
  rerender({ books: [book(20, 'sync')], enabled: true });
  expect(auth.fetchReadingLog).toHaveBeenCalledTimes(1);
  rerender({ books: [book(30)], enabled: true });
  await waitFor(() => expect(auth.fetchReadingLog).toHaveBeenCalledTimes(2));
  rerender({ books: [{ ...book(30), status: 'finished' }], enabled: true });
  await waitFor(() => expect(auth.fetchReadingLog).toHaveBeenCalledTimes(3));
  rerender({ books: [{ ...book(30), id: 2 }], enabled: true });
  await waitFor(() => expect(auth.fetchReadingLog).toHaveBeenCalledTimes(4));
});

test('keeps the previous answer on failure and clears it on sign-out', async () => {
  auth.fetchReadingLog.mockResolvedValueOnce([entry]).mockRejectedValueOnce(new Error('offline'));
  const { result, rerender } = renderHook(({ books }) => useReadingLog(books, true), { initialProps: { books: [book(20)] } });
  await waitFor(() => expect(result.current).toEqual([entry]));
  rerender({ books: [book(30)] });
  await waitFor(() => expect(auth.fetchReadingLog).toHaveBeenCalledTimes(2));
  expect(result.current).toEqual([entry]);
  auth.loggedIn = false;
  rerender({ books: [book(30)] });
  await waitFor(() => expect(result.current).toBeNull());
});

test('ignores a late answer after sign-out', async () => {
  let answer!: (rows: LogEntry[]) => void;
  auth.fetchReadingLog.mockReturnValue(new Promise<LogEntry[]>(resolve => { answer = resolve; }));
  const { result, rerender } = renderHook(({ enabled }) => useReadingLog([book(20)], enabled), { initialProps: { enabled: true } });
  await waitFor(() => expect(auth.fetchReadingLog).toHaveBeenCalledOnce());
  auth.loggedIn = false;
  rerender({ enabled: false });
  await act(async () => answer([entry]));
  expect(result.current).toBeNull();
  expect(localStorage.length).toBe(0);
});

test('a late answer for an older page cannot replace the newer log', async () => {
  let olderAnswer!: (rows: LogEntry[]) => void;
  auth.fetchReadingLog.mockReturnValueOnce(new Promise<LogEntry[]>(resolve => { olderAnswer = resolve; }))
    .mockResolvedValueOnce([entry]);
  const { result, rerender } = renderHook(({ page }) => useReadingLog([book(page)], true), { initialProps: { page: 10 } });
  rerender({ page: 20 });
  await waitFor(() => expect(result.current).toEqual([entry]));
  await act(async () => olderAnswer([]));
  expect(result.current).toEqual([entry]);
});

test('the last log is there at once on the next launch, also without a connection, and goes on sign-out', async () => {
  auth.fetchReadingLog.mockResolvedValueOnce([entry]).mockRejectedValue(new Error('offline'));
  const first = renderHook(() => useReadingLog([book(20)], true));
  expect(first.result.current).toBeNull();
  await waitFor(() => expect(first.result.current).toEqual([entry]));
  first.unmount();
  const second = renderHook(() => useReadingLog([book(20)], true));
  expect(second.result.current).toEqual([entry]);
  await waitFor(() => expect(auth.fetchReadingLog).toHaveBeenCalledTimes(2));
  expect(second.result.current).toEqual([entry]);
  auth.loggedIn = false;
  second.rerender();
  await waitFor(() => expect(second.result.current).toBeNull());
  second.unmount();
  auth.loggedIn = true;
  expect(renderHook(() => useReadingLog([book(20)], false)).result.current).toBeNull();
});

test('a damaged saved log is ignored', () => {
  localStorage.setItem('booktracker_reading_log', '{"not": "a list"}');
  expect(renderHook(() => useReadingLog([], false)).result.current).toBeNull();
  localStorage.setItem('booktracker_reading_log', '[null]');
  expect(renderHook(() => useReadingLog([], false)).result.current).toBeNull();
  localStorage.setItem('booktracker_reading_log', 'oops');
  expect(renderHook(() => useReadingLog([], false)).result.current).toBeNull();
});
