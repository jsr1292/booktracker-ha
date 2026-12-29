import { useRef, useState, type FormEvent } from 'react';
import { countReadsInYear } from '../lib/bookFields';
import type { Book } from '../types';
import Cover from './Cover';
import GoalShelf from './GoalShelf';
import ModalPortal from './ModalPortal';
import PageProgress from './PageProgress';
import FinishEstimate from './FinishEstimate';
import type { LogEntry } from '../lib/readingLog';
import ScreenHeader, { HeaderButton } from './ScreenHeader';
import './Dashboard.css';

interface Props {
  books: Book[];
  log: LogEntry[];
  readingGoal: number;
  onSaveGoal: (goal: number) => Promise<void>;
  onAddBook: () => void;
  onBookClick: (book: Book) => void;
  onSaveProgress: (book: Book, page: number | null) => Promise<void>;
  onFinishBook: (book: Book) => Promise<void>;
  onOpenLibrary: (status?: Book['status']) => void;
  onOpenStats: () => void;
  onOpenAccount: () => void;
}

// The server writes "2026-01-01 10:00:00", the device "2026-01-01T10:00:00.000Z".
const stamp = (value: string | undefined) => (value ?? '').replace(' ', 'T');

/** The book in progress that changed last. It then stays until it leaves "reading", so a
    background sync can't swap the page slider for another book's under the finger. If its
    finish is undone, it gets its place back. */
function useHero(reading: Book[]): Book | undefined {
  const kept = useRef<number | undefined>(undefined);
  const left = useRef<number | undefined>(undefined);
  const hero = reading.find(book => book.id === left.current) ?? reading.find(book => book.id === kept.current)
    ?? reading.reduce<Book | undefined>((newest, book) => !newest || stamp(book.updated_at) > stamp(newest.updated_at) ? book : newest, undefined);
  if (hero?.id === left.current) left.current = undefined;
  else if (hero?.id !== kept.current) left.current = kept.current;
  kept.current = hero?.id;
  return hero;
}

function Row({ book, onOpen }: { book: Book; onOpen: () => void }) {
  const max = book.pages && book.pages > 0 ? book.pages : null;
  const page = book.current_page ?? null;
  return <button type="button" className="hm-row" onClick={onOpen}>
    <span className="hm-row__cover"><Cover book={book} size="S" /></span>
    <span className="hm-row__text">
      <span className="hm-row__title">{book.title}</span>
      <span className="hm-row__author">{book.author}</span>
      {max && <span className="hm-row__bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (page ?? 0) / max * 100)}%` }} /></span>}
    </span>
    {page !== null && <span className="hm-row__count">{max ? `${page} of ${max}` : `Page ${page}`}</span>}
  </button>;
}

function GoalDialog({ goal, onSave, onClose }: { goal: number; onSave: (goal: number) => Promise<void>; onClose: () => void }) {
  const [input, setInput] = useState(String(goal));
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(input);
    if (!Number.isInteger(value) || value < 1 || value > 1000) { setError('Enter a whole number from 1 to 1000'); return; }
    try { await onSave(value); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save goal'); }
  };
  return <ModalPortal><div className="modal-overlay" onClick={onClose}>
    <form className="modal-box hm-goal" role="dialog" aria-modal="true" aria-label="Reading goal" noValidate onSubmit={submit}
      onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <label className="hm-goal__label">Yearly reading goal
        <input className="input-field" type="number" inputMode="numeric" min={1} max={1000} autoFocus value={input} onChange={event => setInput(event.target.value)} />
      </label>
      {error && <p className="hm-goal__error" role="alert">{error}</p>}
      <div className="hm-goal__actions">
        <button type="button" className="btn-quiet" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn-primary">Save goal</button>
      </div>
    </form>
  </div></ModalPortal>;
}

export default function Dashboard({ books, log, readingGoal, onSaveGoal, onAddBook, onBookClick, onSaveProgress, onFinishBook,
  onOpenLibrary, onOpenStats, onOpenAccount }: Props) {
  const [showGoal, setShowGoal] = useState(false);
  const year = new Date().getFullYear();
  const reading = books.filter(book => book.status === 'reading')
    .sort((a, b) => stamp(b.updated_at).localeCompare(stamp(a.updated_at)));
  const hero = useHero(reading);
  const others = reading.filter(book => book !== hero);
  const planned = books.filter(book => book.status === 'planned')
    .sort((a, b) => stamp(a.created_at).localeCompare(stamp(b.created_at)));
  const read = countReadsInYear(books, year);
  const pageless = hero && !(hero.pages && hero.pages > 0);

  return (
    <div className="hm-home">
      <ScreenHeader title="Reading" actions={<HeaderButton icon="user" label="Account" onClick={onOpenAccount} />} />

      {hero ? (
        <div className={`hm-hero${pageless ? ' hm-hero--pageless' : ''}`}
          // A drag that starts on the slider must not also pull the page to refresh.
          onTouchStart={event => { if ((event.target as Element).closest('[role="slider"]')) event.stopPropagation(); }}>
          {/* The title is the accessible way in; the cover only widens the target. */}
          <button type="button" className="hm-hero__cover" tabIndex={-1} aria-hidden="true" onClick={() => onBookClick(hero)}>
            <Cover book={hero} size="L" />
          </button>
          <div className="hm-hero__text">
            <h2><button type="button" className="hm-hero__title" onClick={() => onBookClick(hero)}>{hero.title}</button></h2>
            {hero.author && <p className="hm-hero__author">{hero.author}</p>}
          </div>
          <PageProgress book={hero} onSave={page => onSaveProgress(hero, page)} onFinish={() => onFinishBook(hero)}>
            <FinishEstimate book={hero} log={log} className="hm-hero__estimate" />
          </PageProgress>
        </div>
      ) : books.length === 0 ? (
        <div className="hm-empty">
          <p>Your shelf is empty.</p>
          <button type="button" className="btn-primary" onClick={onAddBook}>Add your first book</button>
        </div>
      ) : planned.length > 0 ? (
        <p className="hm-empty__line">Pick your next book</p>
      ) : (
        <div className="hm-empty">
          <p>Nothing in progress.</p>
          <button type="button" className="btn-quiet" onClick={onAddBook}>Add a book</button>
        </div>
      )}

      {others.length > 0 && (
        <ul className="hm-rows" role="list" aria-label="Also reading">
          {others.map(book => <li key={book.id}><Row book={book} onOpen={() => onBookClick(book)} /></li>)}
        </ul>
      )}

      {planned.length > 0 && (
        <section>
          <h2 className="hm-heading"><button type="button" className="hm-heading__link" onClick={() => onOpenLibrary('planned')}>Up next</button></h2>
          <ul className="hm-next" role="list" aria-label="Up next">
            {planned.map(book => <li key={book.id}>
              <button type="button" className="hm-next__book" aria-label={book.author ? `${book.title}, ${book.author}` : book.title} onClick={() => onBookClick(book)}>
                <Cover book={book} />
              </button>
            </li>)}
          </ul>
        </section>
      )}

      <section>
        <div className="hm-year">
          <h2 className="hm-heading">{year}</h2>
          <button type="button" className="hm-year__goal" onClick={() => setShowGoal(true)}>
            {read} of {readingGoal} {readingGoal === 1 ? 'book' : 'books'}
          </button>
        </div>
        <button type="button" className="hm-year__shelf" aria-label="Open stats" onClick={onOpenStats}>
          <GoalShelf books={books} year={year} goal={readingGoal} />
        </button>
      </section>

      {showGoal && <GoalDialog goal={readingGoal} onSave={onSaveGoal} onClose={() => setShowGoal(false)} />}
    </div>
  );
}
