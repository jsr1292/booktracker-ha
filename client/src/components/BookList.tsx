import { useState, useMemo, useCallback, useEffect, useId, useRef } from 'react';
import type { SyntheticEvent } from 'react';
import type { Book } from '../types';
import SwipeableCard from './SwipeableCard';
import ScreenHeader, { HeaderButton } from './ScreenHeader';
import BottomSheet from './BottomSheet';
import Cover from './Cover';
import Icon from './Icon';
import { haptics } from '../lib/haptics';
import { updateBook } from '../lib/db';
import { localDateISO, swipeRightAction } from '../lib/utils';
import './BookList.css';

type StatusFilter = 'all' | Book['status'];
type SortKey = 'recent' | 'oldest' | 'title' | 'author' | 'rating' | 'pages';
type View = 'covers' | 'list';

export interface BookListProps {
  books: Book[];
  onDelete: (id: number) => void;
  onOpenDetail: (book: Book) => void;
  onRefresh?: () => Promise<void>;
  onAddBook: () => void;
  /** Opens the library narrowed to a series, tag or status. A new `key` re-applies it. */
  initialFilter?: { key: number; series?: string; tag?: string; status?: Book['status'] } | null;
}

const VIEW_KEY = 'booktracker_library_view';

const STATUS_LABEL: Record<Book['status'], string> = {
  reading: 'Reading',
  planned: 'Planned',
  finished: 'Finished',
  abandoned: 'Abandoned',
};

const STATUS_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'reading', label: STATUS_LABEL.reading },
  { key: 'planned', label: STATUS_LABEL.planned },
  { key: 'finished', label: STATUS_LABEL.finished },
  { key: 'abandoned', label: STATUS_LABEL.abandoned },
];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'recent', label: 'Newest' },
  { key: 'oldest', label: 'Oldest' },
  { key: 'title', label: 'Title' },
  { key: 'author', label: 'Author' },
  { key: 'rating', label: 'Rating' },
  { key: 'pages', label: 'Longest' },
];

/** Lowercase and strip accents, so "garcia" finds "García". */
function normalize(text: string | null | undefined): string {
  return (text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function distinct(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
}

function storedView(): View {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'covers'; } catch { return 'covers'; }
}

export default function BookList({ books, onDelete, onOpenDetail, onRefresh, onAddBook, initialFilter }: BookListProps) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>(initialFilter?.status ?? 'all');
  /** The status tab was chosen by a link from another screen, so it is announced like a filter. */
  const [linked, setLinked] = useState(!!initialFilter?.status);
  const [sortKey, setSortKey] = useState<SortKey>('recent');
  const [authorFilter, setAuthorFilter] = useState('');
  const [genreFilter, setGenreFilter] = useState('');
  const [seriesFilter, setSeriesFilter] = useState(initialFilter?.series ?? '');
  const [tagFilter, setTagFilter] = useState(initialFilter?.tag ?? '');
  const [view, setView] = useState<View>(storedView);
  const [sheetOpen, setSheetOpen] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialFilter) return;
    setSearch(''); setStatus(initialFilter.status ?? 'all'); setLinked(!!initialFilter.status);
    setAuthorFilter(''); setGenreFilter('');
    setSeriesFilter(initialFilter.series ?? '');
    setTagFilter(initialFilter.tag ?? '');
  }, [initialFilter?.key]);

  // On narrow phones the tabs scroll sideways; keep the active one in sight.
  useEffect(() => {
    const row = tabs.current;
    const active = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !active) return;
    const hidden = active.offsetLeft + active.offsetWidth - row.clientWidth;
    row.scrollLeft = hidden > 0 ? hidden + 20 : 0;
  }, [status]);

  const allSeries = useMemo(() => distinct(books.map(b => b.series)), [books]);
  const allTags = useMemo(() => distinct(books.flatMap(b => b.tags ?? [])), [books]);
  const allAuthors = useMemo(() => distinct(books.map(b => b.author)), [books]);
  const allGenres = useMemo(() => distinct(books.map(b => b.genre)), [books]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = { all: books.length, reading: 0, planned: 0, finished: 0, abandoned: 0 };
    books.forEach(b => { counts[b.status]++; });
    return counts;
  }, [books]);

  const narrowing = !!(search.trim() || authorFilter || genreFilter || seriesFilter || tagFilter) || (linked && status !== 'all');
  const sheetSet = !!(sortKey !== 'recent' || authorFilter || genreFilter || seriesFilter || tagFilter);

  const matches = useMemo(() => {
    const term = normalize(search.trim());
    const list = books.filter(b => {
      if (status !== 'all' && b.status !== status) return false;
      if (authorFilter && b.author !== authorFilter) return false;
      if (genreFilter && b.genre !== genreFilter) return false;
      if (seriesFilter && b.series !== seriesFilter) return false;
      if (tagFilter && !(b.tags ?? []).includes(tagFilter)) return false;
      return !term || normalize(b.title).includes(term) || normalize(b.author).includes(term);
    });
    const dateOf = (b: Book) => b.date_finished || b.date_started || '';
    return list.sort((a, b) => {
      if (seriesFilter) {
        // Reading order; books without a number go last.
        const ai = a.series_index ?? Infinity, bi = b.series_index ?? Infinity;
        if (ai !== bi) return ai === Infinity ? 1 : bi === Infinity ? -1 : ai - bi;
        return a.title.localeCompare(b.title);
      }
      // Books in progress come first, then the chosen order.
      const inProgress = Number(b.status === 'reading') - Number(a.status === 'reading');
      if (inProgress) return inProgress;
      switch (sortKey) {
        case 'oldest': return dateOf(a).localeCompare(dateOf(b));
        case 'title': return a.title.localeCompare(b.title);
        case 'author': return (a.author ?? '').localeCompare(b.author ?? '');
        case 'rating': return (b.rating ?? 0) - (a.rating ?? 0);
        case 'pages': return (b.pages ?? 0) - (a.pages ?? 0);
        default: return dateOf(b).localeCompare(dateOf(a));
      }
    });
  }, [books, status, search, authorFilter, genreFilter, seriesFilter, tagFilter, sortKey]);

  const handleStatusToggle = useCallback(async (book: Book) => {
    if (!book.id) return;
    const newStatus = swipeRightAction(book.status).status;
    haptics.statusChange();
    const updates: Record<string, unknown> = { status: newStatus };
    if (newStatus === 'finished') {
      // Marking finished — auto-set date_finished to today
      if (!book.date_finished) updates.date_finished = localDateISO();
    } else if (newStatus === 'reading') {
      updates.date_finished = null;
      if (!book.date_started) updates.date_started = localDateISO();
    }
    await updateBook(book.id, updates);
    await onRefresh?.();
  }, [onRefresh]);

  const clearFilters = () => {
    setSearch(''); setAuthorFilter(''); setGenreFilter(''); setSeriesFilter(''); setTagFilter('');
    setStatus('all'); setLinked(false);
  };
  const clearSheet = () => {
    setSortKey('recent'); setAuthorFilter(''); setGenreFilter(''); setSeriesFilter(''); setTagFilter('');
  };
  const chooseView = (next: View) => {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* Private mode: keep it for this visit. */ }
  };

  // The sheet is portalled, but React events still bubble to PullToRefresh around this screen.
  const keepTouch = (e: SyntheticEvent) => e.stopPropagation();

  return (
    <div className="lb">
      <ScreenHeader title="Library" actions={books.length > 0
        ? <HeaderButton icon="filter" label="Filter and sort" dot={sheetSet || (linked && status !== 'all')} onClick={() => setSheetOpen(true)} />
        : undefined} />

      {books.length === 0 ? (
        <div className="lb-empty">
          <p>No books yet.</p>
          <button type="button" className="btn-primary" onClick={onAddBook}>Add your first book</button>
        </div>
      ) : (
        <>
          <div className="lb-search">
            <Icon name="search" size={18} />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search title or author"
              aria-label="Search title or author"
              enterKeyHint="search"
              autoComplete="off"
            />
          </div>

          <div className="lb-tabs" ref={tabs}>
            {STATUS_TABS.filter(t => t.key !== 'abandoned' || statusCounts.abandoned > 0 || status === 'abandoned').map(tab => (
              <button
                key={tab.key}
                type="button"
                className="lb-tab"
                aria-pressed={status === tab.key}
                onClick={() => { setStatus(tab.key); setLinked(false); }}
              >
                <span className="lb-tab__label">{tab.label}</span> <span className="lb-tab__count">{statusCounts[tab.key]}</span>
              </button>
            ))}
          </div>

          {narrowing && matches.length > 0 && (
            <div className="lb-narrowed">
              <span>{matches.length} of {books.length}</span>
              <button type="button" onClick={clearFilters}>Clear</button>
            </div>
          )}

          {matches.length === 0 ? (
            <div className="lb-empty">
              <p>No books match</p>
              <button type="button" className="btn-quiet" onClick={clearFilters}>Clear</button>
            </div>
          ) : view === 'covers' ? (
            <ul className="lb-grid">
              {matches.map(book => <li key={book.id}><BookButton book={book} view="covers" onOpen={onOpenDetail} /></li>)}
            </ul>
          ) : (
            <ul className="lb-list">
              {matches.map(book => (
                <li key={book.id}>
                  <SwipeableCard
                    onSwipeLeft={() => book.id != null && onDelete(book.id)}
                    onSwipeRight={() => handleStatusToggle(book)}
                    leftLabel="Delete"
                    rightLabel={swipeRightAction(book.status).label}
                  >
                    <BookButton book={book} view="list" onOpen={onOpenDetail} />
                  </SwipeableCard>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div onTouchStart={keepTouch} onTouchMove={keepTouch} onTouchEnd={keepTouch}>
        <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Filter and sort">
          <div className="lb-sheet">
            <div className="segmented" role="group" aria-label="View">
              {(['covers', 'list'] as const).map(v => (
                <button key={v} type="button" className={`segmented-item${view === v ? ' active' : ''}`} aria-pressed={view === v} onClick={() => chooseView(v)}>
                  {v === 'covers' ? 'Covers' : 'List'}
                </button>
              ))}
            </div>
            <div className="lb-fields">
              <Select label="Sort" value={sortKey} onChange={v => setSortKey(v as SortKey)}>
                {SORT_OPTIONS.map(opt => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
              </Select>
              <Select label="Author" value={authorFilter} onChange={setAuthorFilter}>
                <option value="">All</option>
                {allAuthors.map(a => <option key={a} value={a}>{a}</option>)}
              </Select>
              <Select label="Genre" value={genreFilter} onChange={setGenreFilter}>
                <option value="">All</option>
                {allGenres.map(g => <option key={g} value={g}>{g}</option>)}
              </Select>
              {allSeries.length > 0 && (
                <Select label="Series" value={seriesFilter} onChange={setSeriesFilter}>
                  <option value="">All</option>
                  {allSeries.map(x => <option key={x} value={x}>{x}</option>)}
                </Select>
              )}
              {allTags.length > 0 && (
                <Select label="Tag" value={tagFilter} onChange={setTagFilter}>
                  <option value="">All</option>
                  {allTags.map(x => <option key={x} value={x}>{x}</option>)}
                </Select>
              )}
            </div>
            <button type="button" className="btn-quiet" disabled={!sheetSet} onClick={clearSheet}>Clear</button>
          </div>
        </BottomSheet>
      </div>
    </div>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="lb-field">
      <span className="lb-field__label">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)}>{children}</select>
      <Icon name="chevron" size={16} />
    </label>
  );
}

function Stars({ rating }: { rating: number }) {
  return <span className="lb-stars"><span aria-hidden="true">{'★'.repeat(rating)}</span><span className="sr-only">{rating} out of 5</span></span>;
}

function Bar({ page, pages }: { page: number; pages: number }) {
  return <span className="lb-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, page / pages * 100)}%` }} /></span>;
}

/** One book, one button: its name is "title, author" and the line under it is its description. */
function BookButton({ book, view, onOpen }: { book: Book; view: View; onOpen: (b: Book) => void }) {
  const id = useId();
  const progress = book.status === 'reading' && book.pages ? { page: book.current_page ?? 0, pages: book.pages } : null;
  const props = {
    type: 'button' as const,
    'aria-label': book.author ? `${book.title}, ${book.author}` : `${book.title}, unknown author`,
    'aria-describedby': id,
    onClick: () => onOpen(book),
  };

  if (view === 'covers') {
    return (
      <button {...props} className="lb-cell">
        <Cover book={book} />
        <span className="lb-cell__title">{book.title}</span>
        <span className="lb-cell__meta" id={id}>
          {progress ? <><Bar {...progress} /><span className="sr-only">Page {progress.page} of {progress.pages}</span></>
            : book.status === 'finished' && book.rating ? <Stars rating={book.rating} />
            : STATUS_LABEL[book.status]}
        </span>
      </button>
    );
  }

  const date = formatDate(book.status === 'finished' ? book.date_finished : book.date_started);
  const rereads = book.past_reads?.length ?? 0;
  return (
    <button {...props} className="lb-row">
      <span className="lb-row__cover"><Cover book={book} size="S" /></span>
      <span className="lb-row__text">
        <span className="lb-row__title">{book.title}</span>
        <span className="lb-row__author">{book.author}</span>
        <span className="lb-row__info" id={id}>
          {progress && <span className="lb-row__progress"><Bar {...progress} /><span>p. {progress.page} / {progress.pages}</span></span>}
          {book.status === 'reading' && !book.pages && book.current_page != null && <span className="lb-row__progress">p. {book.current_page}</span>}
          <span className="lb-row__meta">
            <span>{STATUS_LABEL[book.status]}</span>
            {book.rating ? <Stars rating={book.rating} /> : null}
            {date ? <span>{date}</span> : null}
            {book.series_index != null && book.series ? <span title={book.series}>#{book.series_index}</span> : null}
            {rereads > 0 ? <span title="Re-reads"><span aria-hidden="true">↻ {rereads}</span><span className="sr-only">re-read {rereads} times</span></span> : null}
            {book.pages ? <span>{book.pages}p</span> : null}
            {book.genre ? <span>{book.genre}</span> : null}
          </span>
        </span>
      </span>
    </button>
  );
}
