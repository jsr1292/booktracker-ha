import type { Book } from '../types';

// Keep validation in sync with api/src/index.ts and api/src/shared/validation.ts.
export function sanitize(str: unknown): string {
  if (typeof str !== 'string') return '';
  let out = str;
  let prev: string;
  do { prev = out; out = out.replace(/<[^>]*>/g, ''); } while (out !== prev);
  return out
    .replace(/\bon\w+\s*=\s*\S+/gi, '')
    .replace(/javascript\s*:/gi, '')
    .trim();
}

export function safeDate(dateStr: unknown): string | null {
  if (typeof dateStr !== 'string' || !dateStr) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return null;
  return dateStr;
}

export function cleanFormat(value: unknown): 'paper' | 'ebook' | 'audio' | null {
  return value === 'paper' || value === 'ebook' || value === 'audio' ? value : null;
}

export function cleanSeriesIndex(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 999
    && Math.round(value * 10) / 10 === value ? value : null;
}

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(tag => sanitize(tag).toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 20);
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function cleanPastReads(value: unknown): { date_started: string | null; date_finished: string; rating: number | null }[] {
  if (!Array.isArray(value)) return [];
  if (value.length > 100) throw new ValidationError('past_reads cannot exceed 100 reads');
  return value.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [];
    const date_finished = safeDate(entry.date_finished);
    const date_started = safeDate(entry.date_started);
    if (!date_finished || (entry.date_started != null && !date_started)
      || (date_started && date_started > date_finished)) return [];
    const rating = typeof entry.rating === 'number' && Number.isInteger(entry.rating)
      && entry.rating >= 1 && entry.rating <= 5 ? entry.rating : null;
    return [{ date_started, date_finished, rating }];
  }).sort((a, b) => a.date_finished.localeCompare(b.date_finished));
}

function parseArray(value: unknown): unknown[] {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return []; }
  }
  return Array.isArray(value) ? value : [];
}

/** Normalize legacy rows and all new-field boundaries without changing unrelated fields. */
export function normalizeBook<T extends Partial<Book>>(book: T) {
  return {
    ...book,
    format: cleanFormat(book.format),
    series: sanitize(book.series).slice(0, 200) || null,
    series_index: cleanSeriesIndex(book.series_index),
    tags: cleanTags(parseArray(book.tags)),
    past_reads: cleanPastReads(parseArray(book.past_reads)),
  };
}

/** Completed reads in chronological order; the first read is not a re-read. */
export function readsOf(book: Book) {
  const normalized = normalizeBook(book);
  const reads = [...normalized.past_reads];
  const date_finished = safeDate(book.date_finished);
  if (book.status === 'finished' && date_finished) {
    reads.push({ date_started: safeDate(book.date_started), date_finished, rating: book.rating ?? null });
  }
  return reads.sort((a, b) => a.date_finished.localeCompare(b.date_finished))
    .map((read, index) => ({ ...read, isReread: index > 0 }));
}

export function countReadsInYear(books: Book[], year: number): number {
  return books.reduce((total, book) => total + readsOf(book)
    .filter(read => read.date_finished.startsWith(`${year}-`)).length, 0);
}
