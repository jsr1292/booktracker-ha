import type { Book } from '../types';

export interface LogEntry { book_id: number; from_page: number | null; to_page: number; at: string }

/** Days, today included, that say how fast a book is being read now. */
const RECENT = 14;

function dateNumber(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, date) / 86_400_000);
}

function dayAt(number: number): string {
  return new Date(number * 86_400_000).toISOString().slice(0, 10);
}

function localDay(at: string): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** The first page saved counts from the beginning in the days after a read starts. Later it is only a place to count from. */
function justStarted(book: Book, day: string): boolean {
  return [book.date_started, ...(book.past_reads ?? []).map(read => read.date_started)].some(start => {
    const since = start ? dateNumber(day) - dateNumber(start) : -1;
    return since >= 0 && since < RECENT;
  });
}

/** Pages read per local day, after backward moves are deducted from the latest counted days. */
export function pagesByDay(entries: LogEntry[], books: Book[]): Map<string, number> {
  const known = new Map(books.filter(book => book.id != null).map(book => [book.id!, book]));
  const allocations = new Map<number, { day: string; pages: number }[]>();
  for (const entry of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    const book = known.get(entry.book_id);
    if (!book) continue;
    const day = localDay(entry.at);
    const previous = entry.from_page ?? (justStarted(book, day) ? 0 : entry.to_page);
    const change = entry.to_page - previous;
    const stack = allocations.get(entry.book_id) ?? [];
    if (change > 0) stack.push({ day, pages: change });
    else if (change < 0) {
      let remaining = -change;
      while (remaining > 0 && stack.length) {
        const latest = stack[stack.length - 1];
        const removed = Math.min(remaining, latest.pages);
        latest.pages -= removed;
        remaining -= removed;
        if (!latest.pages) stack.pop();
      }
    }
    allocations.set(entry.book_id, stack);
  }
  const totals = new Map<string, number>();
  for (const stack of allocations.values()) {
    for (const { day, pages } of stack) totals.set(day, (totals.get(day) ?? 0) + pages);
  }
  return new Map([...totals].sort(([a], [b]) => a.localeCompare(b)));
}

export function weekOf(days: Map<string, number>, today: string): number[] {
  const current = dateNumber(today);
  const monday = current - ((new Date(current * 86_400_000).getUTCDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) => days.get(dayAt(monday + index)) ?? 0);
}

export function dayStreak(days: Map<string, number>, today: string): number {
  let date = dateNumber(today);
  if (!days.get(dayAt(date))) date--;
  let length = 0;
  while (days.get(dayAt(date)) && days.get(dayAt(date))! > 0) { length++; date--; }
  return length;
}

export function longestStreak(days: Map<string, number>): number {
  const dates = [...days].filter(([, pages]) => pages > 0).map(([day]) => dateNumber(day)).sort((a, b) => a - b);
  let best = 0;
  let current = 0;
  let previous: number | undefined;
  for (const date of dates) {
    current = previous === date - 1 ? current + 1 : 1;
    best = Math.max(best, current);
    previous = date;
  }
  return best;
}

/** When the book will be done at its pace: since it was started, or in the last two weeks once that is longer ago. */
export function finishEstimate(book: Book, entries: LogEntry[], today: string): { perDay: number; date: string } | null {
  if (book.status !== 'reading' || !book.pages || book.current_page == null || book.current_page >= book.pages) return null;
  const current = dateNumber(today);
  const windowStart = current - RECENT + 1;
  const started = book.date_started ? dateNumber(book.date_started) : null;
  const dayOf = (entry: LogEntry) => dateNumber(localDay(entry.at));
  // Days before the start date belong to an earlier read.
  const own = entries.filter(entry => entry.book_id === book.id && dayOf(entry) <= current && (started === null || dayOf(entry) >= started));
  const recent = own.filter(entry => dayOf(entry) >= windowStart);
  if (own.length && !recent.length) return null;

  let pace: number | null = null;
  if (recent.length && (started === null || started < windowStart)) {
    const firstDay = Math.min(...recent.map(dayOf));
    const older = own.filter(entry => dayOf(entry) < windowStart).map(dayOf);
    // Back after two weeks or more without it: the days away say nothing about the pace now.
    const resumed = older.length > 0 && firstDay - Math.max(...older) >= RECENT;
    const span = current - (older.length && !resumed ? windowStart : firstDay) + 1;
    if (span >= 3) pace = [...pagesByDay(recent, [book]).values()].reduce((sum, pages) => sum + pages, 0) / span;
    else if (resumed) return null;
  }
  // The log is too young to tell, or the whole read is recent.
  if (pace === null && started !== null && current - started >= 2) pace = book.current_page / (current - started + 1);
  if (pace === null || !(pace >= 1)) return null;
  const daysLeft = Math.ceil((book.pages - book.current_page) / pace);
  if (daysLeft > 365) return null;
  return { perDay: Math.round(pace), date: dayAt(current + daysLeft) };
}
