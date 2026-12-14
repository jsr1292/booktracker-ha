import { expect, test } from 'vitest';
import type { Book } from '../types';
import { normalizeBook, readsOf, countReadsInYear } from './bookFields';

const base: Book = { title: 'Book', status: 'reading', created_at: '', updated_at: '' };
test('normalizer supplies old-row defaults and tolerates corrupt JSON', () => {
  expect(normalizeBook(base)).toMatchObject({ format: null, series: null, series_index: null, tags: [], past_reads: [] });
  for (const value of ['{broken', '{}', 'null', 4]) {
    expect(normalizeBook({ ...base, tags: value, past_reads: value } as unknown as Book)).toMatchObject({ tags: [], past_reads: [] });
  }
});
test('normalizer mirrors API scalar and tag validation', () => {
  const value = normalizeBook({ ...base, format: 'vinyl', series: `<b>${'x'.repeat(210)}</b>`, series_index: 1.23,
    tags: [' SPACE ', 'space', '<b>Mixed</b>', '', 9, 't'.repeat(45), ...Array.from({ length: 21 }, (_, i) => `tag${i}`)] } as unknown as Book);
  expect(value).toMatchObject({ format: null, series: 'x'.repeat(200), series_index: null });
  expect(value.tags).toHaveLength(20);
  expect(value.tags.slice(0, 3)).toEqual(['space', 'mixed', 't'.repeat(40)]);
  for (const series_index of [-1, 1000, 1.00000000001, '2', true]) expect(normalizeBook({ ...base, series_index } as Book).series_index).toBeNull();
  for (const series_index of [0, 1.5, 999]) expect(normalizeBook({ ...base, series_index }).series_index).toBe(series_index);
});
test('normalizer sorts valid reads, clears invalid ratings, and refuses history overflow', () => {
  const past_reads = [null, {}, { date_finished: 'bad' }, { date_started: 'bad', date_finished: '2025-01-01' },
    { date_started: '2025-02-02', date_finished: '2025-01-01' },
    { date_finished: '2025-03-01', rating: 7 }, { date_finished: '2025-01-01', rating: 5 }];
  expect(normalizeBook({ ...base, past_reads } as unknown as Book).past_reads).toEqual([
    { date_started: null, date_finished: '2025-01-01', rating: 5 },
    { date_started: null, date_finished: '2025-03-01', rating: null },
  ]);
  const read = { date_started: null, date_finished: '2025-01-01', rating: null };
  expect(normalizeBook({ ...base, past_reads: Array(100).fill(read) }).past_reads).toHaveLength(100);
  expect(() => normalizeBook({ ...base, past_reads: Array(101).fill(read) })).toThrow(/100/);
});
test('shared read helpers count past-only, current, zero-day and missing-start reads', () => {
  const book: Book = { ...base, status: 'finished', date_started: '2026-03-01', date_finished: '2026-03-01', rating: 4,
    past_reads: [{ date_started: null, date_finished: '2025-01-01', rating: 2 },
      { date_started: null, date_finished: '2026-02-01', rating: 3 }] };
  expect(readsOf(book)).toHaveLength(3);
  expect(readsOf(book).map(read => read.isReread)).toEqual([false, true, true]);
  expect(countReadsInYear([book], 2026)).toBe(2);
  expect(countReadsInYear([{ ...book, status: 'reading' }], 2026)).toBe(1);
});


test('history overflow is a dedicated validation error, not a runtime RangeError', () => {
  try {
    normalizeBook({ ...base, past_reads: Array(101).fill({ date_finished: '2025-01-01' }) });
    throw new Error('Expected validation to reject overflow');
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(RangeError);
    expect((error as Error).name).toBe('ValidationError');
    expect((error as Error).message).toBe('past_reads cannot exceed 100 reads');
  }
});
