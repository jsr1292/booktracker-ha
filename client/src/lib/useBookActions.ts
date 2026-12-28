import type { Book } from '../types';
import { updateBook } from './db';
import { onBookChange } from './sync';
import { localDateISO } from './utils';
import type { AppToast } from './useToasts';

export default function useBookActions({ applyBook, refreshBooks, refreshStats, show, dismiss, reportError }: {
  /** Puts one saved book on screen. */
  applyBook: (book: Book) => void;
  refreshBooks: () => Promise<void>;
  refreshStats: () => Promise<void>;
  show: (toast: AppToast) => void;
  dismiss: (id: string) => void;
  reportError: (error: unknown) => void;
}) {
  // Failures reject to the caller, which shows the reason next to the control that was used.
  async function save(book: Book, patch: Partial<Book>, stats = false) {
    if (book.id == null) throw new Error('Book no longer exists');
    applyBook(await updateBook(book.id, patch));
    onBookChange();
    // The saved book is on screen already; the rest catches up behind it. Both report their own errors.
    void refreshBooks();
    if (stats) void refreshStats();
  }

  function undo(id: 'progress' | 'finish', book: Book, patch: Partial<Book>, stats = false) {
    return () => { void save(book, patch, stats).then(() => dismiss(id)).catch(reportError); };
  }

  async function saveProgress(book: Book, page: number | null) {
    const previous = { current_page: book.current_page ?? null };
    await save(book, { current_page: page });
    show({ id: 'progress', message: page == null ? 'Progress cleared' : `Page ${page}`,
      action: { label: 'Undo', onClick: undo('progress', book, previous) } });
  }

  async function finishBook(book: Book) {
    const previous = { status: book.status, date_finished: book.date_finished ?? null, current_page: book.current_page ?? null };
    await save(book, { status: 'finished', date_finished: localDateISO() }, true);
    show({ id: 'finish', message: `Finished ${book.title}`,
      action: { label: 'Undo', onClick: undo('finish', book, previous, true) } });
  }

  async function startReading(book: Book) {
    await save(book, { status: 'reading', date_started: book.date_started || localDateISO() }, true);
  }
  return { saveProgress, finishBook, startReading };
}
