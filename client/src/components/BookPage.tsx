import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Book } from '../types';
import { fetchAuthorWorks, fetchWorkRatings, getCoverUrl, resolveAuthorKey, type OLWork } from '../lib/openLibrary';
import { readsOf, safeDate } from '../lib/bookFields';
import { startReread, updateBook } from '../lib/db';
import BottomSheet from './BottomSheet';
import Cover from './Cover';
import Icon from './Icon';
import PageProgress from './PageProgress';
import { HeaderButton } from './ScreenHeader';
import './BookPage.css';

interface Props {
  book: Book;
  onEdit: () => void;
  onDelete: () => void;
  openLibraryKey?: string;
  onAddBook?: (data: Partial<Book>) => void;
  onSaveProgress: (page: number | null) => Promise<void>;
  onMarkFinished: () => Promise<void>;
  onStartReading: () => Promise<void>;
  /** Called after a reading-history change, with the updated book, so the caller can refresh. */
  onReread?: (book: Book) => void | Promise<void>;
  onOpenSeries?: (series: string) => void;
  onOpenTag?: (tag: string) => void;
}

const FORMAT_LABEL = { paper: 'Paper', ebook: 'Ebook', audio: 'Audio' } as const;
const DESCRIPTION_LIMIT = 400;

/** "12 December", with the year only when it isn't this one. */
function formatDay(value: string | null | undefined): string {
  const date = safeDate(value);
  if (!date) return '';
  const year = Number(date.slice(0, 4)) === new Date().getFullYear() ? undefined : 'numeric';
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year });
}

function formatDate(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function Stars({ rating, label }: { rating: number; label: string }) {
  return <span className="bp-stars" role="img" aria-label={label}>{'★'.repeat(rating)}</span>;
}

function Page({ book, onEdit, onDelete, openLibraryKey, onAddBook, onSaveProgress, onMarkFinished, onStartReading, onReread, onOpenSeries, onOpenTag }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<Element | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [actionError, setActionError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [finishShown, setFinishShown] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [ratings, setRatings] = useState<{ average: number | null; count: number | null } | null>(null);
  const [works, setWorks] = useState<OLWork[]>([]);
  const [worksLoading, setWorksLoading] = useState(false);

  // Mounted afresh for each book, inside a screen that may have been scrolled: start at the top,
  // and find the screen's bar for the options button.
  useLayoutEffect(() => {
    const screen = root.current?.closest('.push-screen');
    if (!screen) return;
    screen.scrollTop = 0;
    setBar(screen.querySelector('.push-screen__actions'));
  }, []);

  // PageProgress offers its own "Mark as finished" at the last page, also while dragging. Watch for it,
  // so there is never a second one.
  useLayoutEffect(() => {
    const node = progress.current;
    if (!node) return;
    const check = () => setFinishShown(!!node.querySelector('.page-progress__finish'));
    check();
    const observer = new MutationObserver(check);
    observer.observe(node, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [book.status]);

  useEffect(() => {
    setRatings(null);
    if (!openLibraryKey) return;
    let cancelled = false;
    fetchWorkRatings(openLibraryKey)
      .then(r => { if (!cancelled) setRatings({ average: r.average, count: r.count }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openLibraryKey]);

  useEffect(() => {
    setWorks([]);
    if (!book.author) return;
    let cancelled = false;
    setWorksLoading(true);
    resolveAuthorKey(book.author)
      .then(key => key && !cancelled ? fetchAuthorWorks(key, openLibraryKey, 10) : [])
      .then(found => { if (!cancelled) setWorks(found); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setWorksLoading(false); });
    return () => { cancelled = true; };
  }, [book.author, openLibraryKey]);

  const run = async (action: () => Promise<void>, fallback: string, setError = setActionError) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setActionError(''); setHistoryError('');
    try { await action(); }
    catch (error) { setError(error instanceof Error ? error.message : fallback); }
    finally { saving.current = false; setBusy(false); }
  };

  const readAgain = () => {
    if (book.id == null || saving.current) return;
    if (!window.confirm('Start reading this book again? Your current read is saved to its reading history.')) return;
    void run(async () => {
      const updated = await startReread(book.id!);
      await onReread?.(updated);
    }, 'Could not start a re-read');
  };

  const pastReads = book.past_reads ?? [];
  const removeRead = (index: number) => {
    if (book.id == null || saving.current) return;
    if (!window.confirm('Remove this read from reading history?')) return;
    void run(async () => {
      const updated = await updateBook(book.id!, { past_reads: pastReads.filter((_, i) => i !== index) });
      await onReread?.(updated);
    }, 'Could not remove read', setHistoryError);
  };

  const addWork = (work: OLWork) => onAddBook?.({
    title: work.title,
    author: book.author ?? undefined,
    cover_url: work.coverId ? getCoverUrl(work.coverId, 'M') ?? undefined : undefined,
    description: work.description ?? undefined,
    status: 'planned',
    openlibrary_key: work.key,
  });

  const readCount = readsOf(book).length;
  const tags = book.tags ?? [];
  const facts = [book.pages ? `${book.pages} pages` : '', book.genre, book.language, book.format ? FORMAT_LABEL[book.format] : ''].filter(Boolean).join(' · ');
  const started = formatDay(book.date_started), ended = formatDay(book.date_finished);
  const dates = [book.status === 'abandoned' ? 'Abandoned' : '', started && `Started ${started}`, ended && `Finished ${ended}`].filter(Boolean).join(' · ');
  const series = book.series ? `${book.series_index != null ? `Book ${book.series_index} · ` : ''}${book.series}` : '';
  const description = book.description ?? '';
  const long = description.length > DESCRIPTION_LIMIT;

  const action = (label: string, kind: 'btn-primary' | 'btn-quiet', onClick: () => void) =>
    <button type="button" className={`${kind} bp-action`} disabled={busy} onClick={onClick}>{label}</button>;

  const options = <HeaderButton icon="more" label="Book options" onClick={() => setMenu(true)} />;

  return <div className="bp" ref={root}>
    {bar ? createPortal(options, bar) : <div className="bp-bar">{options}</div>}

    <Cover book={book} size="L" label className="bp-cover" />
    <h1 className="bp-title">{book.title}</h1>
    {book.author && <p className="bp-author">{book.author}</p>}
    {series && (onOpenSeries
      ? <button type="button" className="bp-series" onClick={() => onOpenSeries(book.series!)}>{series}<Icon name="chevron" size={16} /></button>
      : <p className="bp-series">{series}</p>)}
    {!!book.rating && <p className="bp-rating"><Stars rating={book.rating} label={`Your rating: ${book.rating} out of 5`} /></p>}

    <div className="bp-actions">
      {book.status === 'reading' && <>
        <div ref={progress}><PageProgress book={book} onSave={onSaveProgress} onFinish={onMarkFinished} /></div>
        {!finishShown && action('Mark as finished', 'btn-quiet', () => void run(onMarkFinished, 'Could not mark as finished'))}
      </>}
      {book.status === 'planned' && action('Start reading', 'btn-primary', () => void run(onStartReading, 'Could not start this book'))}
      {book.status === 'abandoned' && action('Pick it up again', 'btn-primary', () => void run(onStartReading, 'Could not start this book'))}
      {book.status === 'finished' && book.id != null && action('Read again', 'btn-quiet', readAgain)}
      {actionError && <p className="bp-error" role="alert">{actionError}</p>}
    </div>

    {(facts || dates) && <div className="bp-facts">
      {facts && <p>{facts}</p>}
      {dates && <p>{dates}</p>}
    </div>}
    {!!ratings?.average && <p className="bp-community">
      <span className="bp-community__score">★ {ratings.average.toFixed(1)}</span>
      {ratings.count ? ` · ${ratings.count.toLocaleString('en-US')} ratings on Open Library` : ' · on Open Library'}
    </p>}

    {description && <div className="bp-description">
      <p>{long && !expanded ? `${description.slice(0, DESCRIPTION_LIMIT).trimEnd()}…` : description}</p>
      {long && <button type="button" className="bp-text-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Less' : 'More'}</button>}
    </div>}

    <h2 className="bp-heading">Notes</h2>
    {book.notes
      ? <p className="bp-notes">{book.notes}</p>
      : <button type="button" className="bp-text-button bp-add-note" onClick={onEdit}>Add a note</button>}

    {tags.length > 0 && <>
      <h2 className="bp-heading">Tags</h2>
      <div className="bp-tags">
        {tags.map(tag => onOpenTag
          ? <button key={tag} type="button" className="bp-tag" onClick={() => onOpenTag(tag)}>{tag}</button>
          : <span key={tag} className="bp-tag">{tag}</span>)}
      </div>
    </>}

    {(pastReads.length > 0 || historyError) && <>
      <div className="bp-history-head">
        <h2 className="bp-heading">Reading history</h2>
        <span>Read {readCount === 1 ? 'once' : `${readCount} times`}</span>
      </div>
      <ul className="bp-history">
        {pastReads.map((read, i) => {
          const range = `${read.date_started ? `${formatDate(read.date_started)} – ` : ''}${formatDate(read.date_finished)}`;
          return <li key={`${read.date_finished}-${i}`}>
            <span className="bp-history__dates">{read.date_started ? `${formatDay(read.date_started)} – ` : 'Finished '}{formatDay(read.date_finished)}</span>
            {read.rating ? <Stars rating={read.rating} label={`${read.rating} out of 5`} /> : null}
            <button type="button" className="bp-remove" disabled={busy} aria-label={`Remove read from ${range}`} onClick={() => removeRead(i)}><Icon name="close" size={18} /></button>
          </li>;
        })}
      </ul>
      {historyError && <p className="bp-error" role="alert">{historyError}</p>}
    </>}

    {book.author && (worksLoading || works.length > 0) && <>
      <h2 className="bp-heading">More by {book.author}</h2>
      <ul className="bp-works" aria-busy={worksLoading}>
        {worksLoading
          ? [1, 2, 3].map(i => <li key={i} className="bp-work"><div className="bp-work__placeholder" /></li>)
          : works.map(work => <li key={work.key} className="bp-work"><Work work={work} author={book.author!} onAdd={onAddBook ? () => addWork(work) : undefined} /></li>)}
      </ul>
    </>}

    <BottomSheet open={menu} onClose={() => setMenu(false)}>
      <div className="bp-menu">
        <button type="button" onClick={() => { setMenu(false); onEdit(); }}>Edit</button>
        <button type="button" className="bp-menu__delete" onClick={() => { setMenu(false); onDelete(); }}>Delete</button>
      </div>
    </BottomSheet>
  </div>;
}

function Work({ work, author, onAdd }: { work: OLWork; author: string; onAdd?: () => void }) {
  const cover = { title: work.title, author, cover_url: work.coverId ? getCoverUrl(work.coverId, 'M') : null };
  const content = <>
    <Cover book={cover} />
    <span className="bp-work__title">{work.title}</span>
    {work.year && <span className="bp-work__year">{work.year}</span>}
  </>;
  if (!onAdd) return content;
  return <button type="button" aria-label={`Add ${work.title}`} onClick={onAdd}>{content}<span className="bp-work__add"><Icon name="plus" size={18} /></span></button>;
}

export default function BookPage(props: Props) {
  return <Page key={props.book.id ?? props.book.title} {...props} />;
}
