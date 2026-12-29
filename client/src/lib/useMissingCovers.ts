import { useCallback, useEffect, useRef, useState } from 'react';
import type { Book } from '../types';
import { findMissingCovers, type CoverProgress, type CoverReport } from './missingCovers';
import { onBookChange } from './sync';
import type { AppToast } from './useToasts';

export type CoverSearchState =
  | { phase: 'idle' | 'offline' }
  | ({ phase: 'checking' | 'searching' } & CoverProgress)
  | { phase: 'finished' | 'stopped'; report: CoverReport };

/** Runs cover searches outside any screen, so closing the sheet doesn't end one. Signing out ends them all. */
export default function useMissingCovers({ applyBook, showToast, dismissToast }: {
  /** Puts one saved book on screen. */
  applyBook: (book: Book) => void;
  showToast: (toast: AppToast) => void;
  dismissToast: (id: string) => void;
}) {
  const [state, setState] = useState<CoverSearchState>({ phase: 'idle' });
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;
  const run = useRef<AbortController | null>(null);
  const silent = useRef(new AbortController());
  const lastSilent = useRef<Promise<unknown>>(Promise.resolve());

  const search = useCallback(async (books: Book[], signal: AbortSignal, onProgress?: (progress: CoverProgress) => void) => {
    const report = await findMissingCovers(books, { signal, onProgress, onSaved: book => { if (!signal.aborted) applyBook(book); } });
    if (report.found.length) onBookChange();
    return report;
  }, [applyBook]);

  const start = useCallback(async (books: Book[]) => {
    setOpen(true);
    dismissToast('covers');
    if (run.current) return;
    if (!navigator.onLine) { setState({ phase: 'offline' }); return; }
    const mine = run.current = new AbortController();
    setState({ phase: 'checking', done: 0, total: books.filter(book => book.cover_url).length, found: 0 });
    const report = await search(books, mine.signal, progress => { if (run.current === mine) setState(progress); })
      .catch((): CoverReport => ({ found: [], none: [], unanswered: books, stopped: false }));
    // Signing out let go of this run: its result belongs to the account that left.
    if (run.current !== mine) return;
    run.current = null;
    setState({ phase: report.stopped ? 'stopped' : 'finished', report });
    if (openRef.current) return;
    const found = report.found.length;
    showToast({ id: 'covers', message: found ? `Found ${found} ${found === 1 ? 'cover' : 'covers'}` : 'No new covers found',
      action: { label: 'Show', onClick: () => { setOpen(true); dismissToast('covers'); } } });
  }, [search, showToast, dismissToast]);

  /** For a book just added. One at a time, so adding several doesn't flood the sources. */
  const fillIn = useCallback((book: Book) => {
    const { signal } = silent.current;
    lastSilent.current = lastSilent.current.then(() => signal.aborted ? undefined : search([book], signal)).catch(() => {});
  }, [search]);

  const stop = useCallback(() => run.current?.abort(), []);
  const close = useCallback(() => setOpen(false), []);
  const endAll = useCallback(() => {
    run.current?.abort();
    run.current = null;
    silent.current.abort();
    silent.current = new AbortController();
  }, []);
  const reset = useCallback(() => {
    endAll();
    setOpen(false);
    setState({ phase: 'idle' });
    dismissToast('covers');
  }, [endAll, dismissToast]);
  useEffect(() => endAll, [endAll]);

  return { state, open, start, fillIn, stop, close, reset };
}
