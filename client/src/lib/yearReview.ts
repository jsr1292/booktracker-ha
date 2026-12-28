import type { Book } from '../types';
import { readsOf } from './bookFields';

export type Format = 'paper' | 'ebook' | 'audio';

export interface YearRead {
  book: Book;
  date_started: string | null;
  date_finished: string;
  rating: number | null;
  isReread: boolean;
  pages: number | null;
  days: number | null;
}

export interface YearReview {
  year: number;
  reads: YearRead[];
  readsCount: number;
  pages: number;
  months: number[];
  topRated: YearRead[];
  longest: YearRead | null;
  shortest: YearRead | null;
  fastest: YearRead | null;
  favouriteGenre: { name: string; count: number } | null;
  favouriteAuthor: { name: string; count: number } | null;
  formats: { format: Format; count: number }[];
  rereads: number;
  first: YearRead | null;
  last: YearRead | null;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

function allReads(books: Book[]): YearRead[] {
  return books.flatMap(book => readsOf(book).map(r => ({
    book,
    date_started: r.date_started,
    date_finished: r.date_finished,
    rating: r.rating,
    isReread: r.isReread,
    pages: book.pages && book.pages > 0 ? book.pages : null,
    days: r.date_started ? daysBetween(r.date_started, r.date_finished) : null,
  })));
}

/** Years (newest first) in which at least one read was finished. */
export function yearsWithReads(books: Book[]): number[] {
  const years = new Set<number>();
  for (const r of allReads(books)) years.add(Number(r.date_finished.slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

function favourite(values: (string | null | undefined)[]): { name: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const v of values) {
    const name = v?.trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  let best: { name: string; count: number } | null = null;
  for (const [name, count] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!best || count > best.count) best = { name, count };
  }
  return best;
}

export function computeYearReview(books: Book[], year: number): YearReview {
  const reads = allReads(books)
    .filter(r => r.date_finished.startsWith(`${year}-`))
    .sort((a, b) => a.date_finished.localeCompare(b.date_finished) || a.book.title.localeCompare(b.book.title));
  const months = Array<number>(12).fill(0);
  for (const r of reads) months[Number(r.date_finished.slice(5, 7)) - 1]++;
  const withPages = reads.filter(r => r.pages);
  const withDays = reads.filter(r => r.days !== null && r.days >= 0);
  const formats = (['paper', 'ebook', 'audio'] as Format[])
    .map(format => ({ format, count: reads.filter(r => r.book.format === format).length }))
    .filter(f => f.count > 0);
  return {
    year,
    reads,
    readsCount: reads.length,
    pages: reads.reduce((s, r) => s + (r.pages ?? 0), 0),
    months,
    topRated: reads.filter(r => r.rating)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.date_finished.localeCompare(b.date_finished))
      .slice(0, 3),
    longest: withPages.reduce<YearRead | null>((m, r) => (!m || r.pages! > m.pages! ? r : m), null),
    shortest: withPages.reduce<YearRead | null>((m, r) => (!m || r.pages! < m.pages! ? r : m), null),
    fastest: withDays.reduce<YearRead | null>((m, r) => (!m || r.days! < m.days! ? r : m), null),
    favouriteGenre: favourite(reads.map(r => r.book.genre)),
    favouriteAuthor: favourite(reads.map(r => r.book.author)),
    formats,
    rereads: reads.filter(r => r.isReread).length,
    first: reads[0] ?? null,
    last: reads[reads.length - 1] ?? null,
  };
}
