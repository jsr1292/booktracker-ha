import { useRef } from 'react';
import type { Book } from '../types';
import BottomSheet from './BottomSheet';
import './StatDetail.css';

export type StatKey = 'books' | 'pages' | 'streak' | 'pace' | 'rating';

interface Props {
  stat: StatKey | null;
  books: Book[];
  streak: number | null;
  onClose: () => void;
}

const TITLES: Record<StatKey, string> = {
  books: 'Finished books', pages: 'Pages', streak: 'Reading streak', pace: 'Reading pace', rating: 'Ratings',
};

interface Row { label: string; value?: string; head?: boolean }

const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

function formatDate(date: string): string {
  return new Date(date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Pages a day for every finished book with both dates, fastest first, and their average. */
export function readingPaces(books: Book[]) {
  const paces = books.filter(b => b.status === 'finished' && b.date_started && b.date_finished).map(b => {
    const days = Math.max(1, Math.round((Date.parse(b.date_finished!) - Date.parse(b.date_started!)) / 86400000));
    const pages = b.pages ?? 100;
    return { title: b.title, pages, days, perDay: Math.round(pages / days) };
  }).sort((a, b) => b.perDay - a.perDay);
  const average = paces.length ? Math.round(paces.reduce((sum, p) => sum + p.perDay, 0) / paces.length) : null;
  return { paces, average };
}

/** All-time figures behind the numbers on Stats. */
function rowsFor(stat: StatKey, books: Book[], streak: number | null): Row[] {
  const finished = books.filter(b => b.status === 'finished');
  if (!finished.length) return [];
  if (stat === 'books') {
    return [{ label: 'All time', value: plural(finished.length, 'book'), head: true },
      ...[...finished].sort((a, b) => (b.date_finished ?? '').localeCompare(a.date_finished ?? ''))
        .map(b => ({ label: b.title, value: b.date_finished ? formatDate(b.date_finished) : '—' }))];
  }
  if (stat === 'pages') {
    const total = finished.reduce((sum, b) => sum + (b.pages ?? 0), 0);
    return [{ label: 'All time', value: plural(total, 'page'), head: true },
      ...[...finished].sort((a, b) => (b.pages ?? 0) - (a.pages ?? 0))
        .map(b => ({ label: b.title, value: b.pages ? plural(b.pages, 'page') : '—' }))];
  }
  if (stat === 'streak') {
    const months = new Map<string, number>();
    for (const b of finished) {
      if (!b.date_finished) continue;
      const month = b.date_finished.slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
    }
    const rows: Row[] = [...months].sort((a, b) => b[0].localeCompare(a[0])).map(([month, count]) => ({
      label: new Date(`${month}-01T00:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      value: plural(count, 'book'),
    }));
    return streak === null ? rows : [{ label: 'Current streak', value: plural(streak, 'month'), head: true }, ...rows];
  }
  if (stat === 'pace') {
    const { paces, average } = readingPaces(books);
    if (average === null) return [];
    return [{ label: 'Average pace', value: `${average} pages a day`, head: true },
      ...paces.map(p => ({ label: p.title, value: `${p.perDay} a day · ${p.pages} pages in ${plural(p.days, 'day')}` }))];
  }
  const rated = finished.filter(b => b.rating != null);
  const rows: Row[] = [];
  if (rated.length) {
    rows.push({ label: 'All-time average', value: (rated.reduce((sum, b) => sum + b.rating!, 0) / rated.length).toFixed(1), head: true });
  }
  for (const rating of [5, 4, 3, 2, 1]) {
    const group = rated.filter(b => b.rating === rating);
    if (!group.length) continue;
    rows.push({ label: stars(rating), value: plural(group.length, 'book'), head: true }, ...group.map(b => ({ label: b.title })));
  }
  const unrated = finished.length - rated.length;
  if (unrated) rows.push({ label: 'Unrated', value: plural(unrated, 'book'), head: true });
  return rows;
}

export default function StatDetail({ stat, books, streak, onClose }: Props) {
  // Kept while the sheet slides away, so it does not empty under the finger.
  const last = useRef<StatKey>('books');
  if (stat) last.current = stat;
  const rows = rowsFor(last.current, books, streak);

  return (
    <BottomSheet open={stat !== null} onClose={onClose} title={TITLES[last.current]}>
      <div className="st-detail">
        {rows.length === 0
          ? <p className="st-detail__empty">{last.current === 'pace'
            ? 'Add a start date to a finished book to see your pace.' : 'Finish a book to see this.'}</p>
          : <ul>{rows.map((row, i) => (
            <li key={i} className={row.head ? 'is-head' : undefined}>
              <span className="st-detail__label">{row.label}</span>
              {row.value && <span className="st-detail__value">{row.value}</span>}
            </li>
          ))}</ul>}
      </div>
    </BottomSheet>
  );
}
