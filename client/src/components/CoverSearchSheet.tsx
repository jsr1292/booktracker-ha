import type { Book } from '../types';
import type { CoverSearchState } from '../lib/useMissingCovers';
import BottomSheet from './BottomSheet';
import './CoverSearchSheet.css';

interface Props {
  open: boolean;
  state: CoverSearchState;
  onClose: () => void;
  onStop: () => void;
  onRetry: () => void;
  onBook: (book: Book) => void;
}

function BookRows({ title, note, books, onBook }: { title: string; note?: string; books: Book[]; onBook: (book: Book) => void }) {
  if (!books.length) return null;
  return <section className="cover-search__section">
    <h3>{title}</h3>
    {note && <p>{note}</p>}
    <div className="cover-search__books">{books.map(book => <button key={book.id} type="button" onClick={() => onBook(book)}>
      <span>{book.title}</span>{book.author && <small>{book.author}</small>}
    </button>)}</div>
  </section>;
}

function heading(state: CoverSearchState): string {
  if (state.phase === 'offline') return "You're offline. Connect and try again.";
  if (state.phase === 'checking') return 'Checking your covers';
  if (state.phase === 'searching') return 'Looking for covers';
  if (!('report' in state)) return '';
  const { found, none, unanswered } = state.report;
  if (state.phase === 'stopped') return `Stopped. Found ${found.length} ${found.length === 1 ? 'cover' : 'covers'}.`;
  const total = found.length + none.length + unanswered.length;
  if (!total) return 'Every book has a cover.';
  if (!found.length) return 'No new covers found.';
  return `Found ${found.length === 1 ? 'a cover' : 'covers'} for ${found.length} of ${total} ${total === 1 ? 'book' : 'books'}.`;
}

export default function CoverSearchSheet({ open, state, onClose, onStop, onRetry, onBook }: Props) {
  const running = state.phase === 'checking' || state.phase === 'searching';
  const report = state.phase === 'finished' ? state.report : null;
  const retry = state.phase === 'stopped' ? 'Start again' : state.phase === 'offline' || report?.unanswered.length ? 'Try again' : null;
  return <BottomSheet open={open} onClose={onClose} title="Missing covers">
    <div className="cover-search">
      {/* The only part read aloud by itself: the count changes too often for that. */}
      <p className="cover-search__status" role="status">{heading(state)}</p>
      {running ? <>
        <div className="cover-search__track" role="progressbar" aria-label={heading(state)}
          aria-valuemin={0} aria-valuemax={state.total} aria-valuenow={state.done}>
          <div style={{ transform: `scaleX(${state.total ? state.done / state.total : 0})` }} />
        </div>
        <p className="cover-search__count">{state.done} of {state.total}{state.phase === 'searching' && ` ${state.total === 1 ? 'book' : 'books'} · ${state.found} found`}</p>
        <p className="cover-search__hint">You can close this. It carries on while the app is open.</p>
        <button type="button" className="btn-quiet" onClick={onStop}>Stop</button>
      </> : <>
        {report && <>
          <BookRows title="No cover found" books={report.none} onBook={onBook} />
          <BookRows title="Couldn't check" note="A source didn't answer. Try again later." books={report.unanswered} onBook={onBook} />
        </>}
        <div className="cover-search__actions">
          {retry && <button type="button" className="btn-quiet" onClick={onRetry}>{retry}</button>}
          <button type="button" className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </>}
    </div>
  </BottomSheet>;
}
