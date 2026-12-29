import { useState, lazy, Suspense } from 'react';
import { dayStreak, pagesByDay, type LogEntry } from '../lib/readingLog';
import { localDateISO } from '../lib/utils';
import { readsOf } from '../lib/bookFields';
import type { Book, Stats as StatsData } from '../types';
import GoalShelf from './GoalShelf';
import Icon from './Icon';
import PushScreen from './PushScreen';
import ReadRow from './ReadRow';
import ScreenHeader, { HeaderButton } from './ScreenHeader';
import StatDetail, { readingPaces, type StatKey } from './StatDetail';
import ReadingWeek, { ReadingDaysSheet } from './ReadingWeek';
import { computeYearReview, yearsWithReads } from '../lib/yearReview';
import './Stats.css';

const Charts = lazy(() => import('./Charts'));
const Achievements = lazy(() => import('./Achievements'));
const ReadingTimeline = lazy(() => import('./ReadingTimeline'));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Props {
  stats: StatsData | null;
  books: Book[];
  /** Null when there is none to show. */
  log: LogEntry[] | null;
  readingGoal: number;
  onBookClick: (book: Book) => void;
  onOpenYearReview: (year: number) => void;
  onOpenAccount: () => void;
  onAddBook: () => void;
}

const pagesLabel = (month: number, pages: number) => `${MONTHS[month]}, ${pages.toLocaleString('en-US')} ${pages === 1 ? 'page' : 'pages'}`;

function PagesByMonth({ pages, upTo }: { pages: number[]; upTo: number }) {
  const [picked, setPicked] = useState<number | null>(null);
  const max = Math.max(...pages);
  const best = pages.indexOf(max);
  return (
    <section className="st-months">
      <h2>Pages by month</h2>
      <p className="st-readout" aria-live="polite">
        {picked !== null ? pagesLabel(picked, pages[picked]) : max > 0 ? `Best: ${pagesLabel(best, max)}` : 'No pages yet'}
      </p>
      <div className="st-bars">
        {pages.map((value, month) => {
          const letter = <span className="st-bars__letter" aria-hidden="true">{MONTHS[month][0]}</span>;
          // Months still to come are only a letter.
          if (month > upTo) return <div key={month} className="st-bars__month"><span className="st-bars__area" />{letter}</div>;
          return (
            <button key={month} type="button" className={`st-bars__month${picked === month ? ' is-picked' : ''}`}
              aria-label={pagesLabel(month, value)} onClick={() => setPicked(month)} onFocus={() => setPicked(month)}>
              <span className="st-bars__area">
                {value > 0 && <span className="st-bars__bar" style={{ height: `${(value / max) * 100}%` }} />}
              </span>
              {letter}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Row({ label, value, onClick }: { label: string; value?: string; onClick: () => void }) {
  // Safari does not focus a clicked button; the screen that opens returns focus to it.
  return (
    <button type="button" className="st-row" onClick={event => { event.currentTarget.focus(); onClick(); }}>
      <span className="st-row__label">{label}</span>{' '}
      {value && <span className="st-row__value">{value}</span>}
      <Icon name="chevron" size={17} />
    </button>
  );
}

export default function Stats({ stats, books, log, readingGoal, onBookClick, onOpenYearReview, onOpenAccount, onAddBook }: Props) {
  const [detail, setDetail] = useState<StatKey | null>(null);
  const [readingDaysOpen, setReadingDaysOpen] = useState(false);
  const [screen, setScreen] = useState<'awards' | 'charts' | 'timeline' | null>(null);
  const account = <HeaderButton icon="user" label="Account" onClick={onOpenAccount} />;

  if (!books.length) {
    return (
      <div>
        <ScreenHeader title="Stats" actions={account} />
        <div className="st-empty">
          <p>Your stats appear once you add a book.</p>
          <button type="button" className="btn-primary" onClick={onAddBook}>Add your first book</button>
        </div>
      </div>
    );
  }

  const today = new Date();
  const thisYear = today.getFullYear();
  // This year, or the latest one with a finished read.
  const latest = yearsWithReads(books).find(y => y <= thisYear);
  const year = latest ?? thisYear;
  const review = computeYearReview(books, year);
  const pages = Array<number>(12).fill(0);
  for (const read of review.reads) pages[Number(read.date_finished.slice(5, 7)) - 1] += read.pages ?? 0;
  const ratings = review.reads.flatMap(read => (read.rating ? [read.rating] : []));
  const rating = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '—';
  const pace = readingPaces(books).average;
  const streak = stats?.current_streak ?? null;
  const todayKey = localDateISO();
  const days = log && pagesByDay(log, books);
  const readingStreak = days ? dayStreak(days, todayKey) : 0;
  const finished = books.flatMap(book => readsOf(book).map(read => ({ book, read })))
    .sort((a, b) => b.read.date_finished.localeCompare(a.read.date_finished)).slice(0, 5);

  const numbers: { key: StatKey; value: string; label: string }[] = [
    { key: 'books', value: review.readsCount.toLocaleString('en-US'), label: `of ${readingGoal} books` },
    { key: 'pages', value: review.pages.toLocaleString('en-US'), label: 'pages' },
    { key: 'rating', value: rating, label: 'avg rating' },
  ];

  const formatDay = (date: string) => new Date(date + 'T00:00:00').toLocaleDateString('en-GB',
    { day: 'numeric', month: 'long', year: date.startsWith(`${thisYear}-`) ? undefined : 'numeric' });

  return (
    <div className="st-screen">
      <ScreenHeader title={String(year)} actions={account} />
      {year !== thisYear && <p className="st-note">No books finished in {thisYear} yet.</p>}
      <GoalShelf books={books} year={year} goal={readingGoal} />

      <div className="st-numbers">
        {numbers.map(n => (
          <button key={n.key} type="button" onClick={event => { event.currentTarget.focus(); setDetail(n.key); }}>
            <span className="st-numbers__value">{n.value}</span>{' '}
            <span className="st-numbers__label">{n.label}</span>
          </button>
        ))}
      </div>

      {days && <ReadingWeek days={days} today={todayKey} />}
      <PagesByMonth key={year} pages={pages} upTo={year === thisYear ? today.getMonth() : 11} />

      <div className="st-rows">
        {days && <Row label="Reading days" value={readingStreak === 0 ? '—' : `${readingStreak} ${readingStreak === 1 ? 'day' : 'days'}`} onClick={() => setReadingDaysOpen(true)} />}
        <Row label="Pace" value={pace === null ? '—' : `${pace} pages a day`} onClick={() => setDetail('pace')} />
        <Row label="Streak" value={streak === null ? '—' : `${streak} ${streak === 1 ? 'month' : 'months'}`} onClick={() => setDetail('streak')} />
        {latest !== undefined && <Row label="Year in review" onClick={() => onOpenYearReview(year)} />}
        {stats && <Row label="Awards" value={`${stats.achievements.filter(a => a.unlocked).length} of ${stats.achievements.length}`} onClick={() => setScreen('awards')} />}
        {stats && <Row label="All charts" onClick={() => setScreen('charts')} />}
      </div>

      <section className="st-finished">
        <div className="st-finished__head">
          <h2>Finished</h2>
          <button type="button" onClick={event => { event.currentTarget.focus(); setScreen('timeline'); }}>See all</button>
        </div>
        {finished.length === 0 && <p className="st-note">Books you finish show up here.</p>}
        {finished.map(({ book, read }, index) => (
          <ReadRow key={`${book.id}-${index}`} book={book} onClick={onBookClick} reread={read.isReread} rating={read.rating}
            meta={[formatDay(read.date_finished)]} />
        ))}
      </section>

      <StatDetail stat={detail} books={books} streak={streak} onClose={() => setDetail(null)} />
      {days && <ReadingDaysSheet open={readingDaysOpen} onClose={() => setReadingDaysOpen(false)} days={days} today={todayKey} />}

      <PushScreen open={screen !== null} onClose={() => setScreen(null)}
        title={screen === 'awards' ? 'Awards' : screen === 'charts' ? 'All charts' : 'Timeline'}
        label={screen === 'awards' ? 'Awards' : screen === 'charts' ? 'All charts' : 'Timeline'}>
        <div className="st-push">
          <Suspense fallback={<p className="st-note">Loading…</p>}>
            {screen === 'awards' && stats && <Achievements stats={stats} />}
            {screen === 'charts' && stats && <Charts stats={stats} books={books} />}
            {screen === 'timeline' && <ReadingTimeline books={books} onBookClick={onBookClick} />}
          </Suspense>
        </div>
      </PushScreen>
    </div>
  );
}
