import type { Book } from '../types';
import { findCover } from './bookSources';
import { checkImage } from './coverImage';
import { db, saveCover } from './db';

export interface CoverProgress { phase: 'checking' | 'searching'; done: number; total: number; found: number }
export interface CoverReport { found: Book[]; none: Book[]; unanswered: Book[]; stopped: boolean }

const KNOWN_OPEN_LIBRARY_COVER = 'https://covers.openlibrary.org/b/id/8739161-M.jpg?default=false';
let lastAppleAt: number | null = null;
let appleQueue: Promise<void> = Promise.resolve();

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error('Stopped'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new Error('Stopped')); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function untilAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(new Error('Stopped'));
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(new Error('Stopped')); };
    signal.addEventListener('abort', abort, { once: true });
    work.then(value => { signal.removeEventListener('abort', abort); resolve(value); }, error => {
      signal.removeEventListener('abort', abort); reject(error);
    });
  });
}

function isOpenLibrary(url: string): boolean {
  try { return new URL(url).hostname === 'covers.openlibrary.org'; }
  catch { return false; }
}

function beforeApple(signal?: AbortSignal): Promise<void> {
  const turn = appleQueue.catch(() => {}).then(async () => {
    if (signal?.aborted) throw new Error('Stopped');
    if (lastAppleAt !== null) await wait(Math.max(0, lastAppleAt + 3100 - Date.now()), signal);
    if (signal?.aborted) throw new Error('Stopped');
    lastAppleAt = Date.now();
  });
  appleQueue = turn.catch(() => {});
  return turn;
}

export async function findMissingCovers(books: Book[], options: {
  signal?: AbortSignal; onProgress?: (p: CoverProgress) => void; onSaved?: (book: Book) => void;
} = {}): Promise<CoverReport> {
  const report: CoverReport = { found: [], none: [], unanswered: [], stopped: false };
  const eligible = books.filter(book => book.id !== undefined);
  const covered = eligible.filter(book => !!book.cover_url);
  const missing = eligible.filter(book => !book.cover_url);
  let checked = 0;
  let openLibraryLoaded = false;
  const brokenOpenLibrary: Book[] = [];
  options.onProgress?.({ phase: 'checking', done: 0, total: covered.length, found: 0 });
  for (let i = 0; i < covered.length; i += 6) {
    const batch = covered.slice(i, i + 6);
    const results = await untilAbort(Promise.all(batch.map(book => checkImage(book.cover_url!))), options.signal).catch(() => null);
    if (!results) return { ...report, stopped: true };
    for (let j = 0; j < batch.length; j++) {
      const book = batch[j];
      const result = results[j];
      if (result === 'unknown') report.unanswered.push(book);
      else if (result === 'broken') {
        if (isOpenLibrary(book.cover_url!)) brokenOpenLibrary.push(book);
        else missing.push(book);
      } else if (isOpenLibrary(book.cover_url!)) openLibraryLoaded = true;
      checked++;
      options.onProgress?.({ phase: 'checking', done: checked, total: covered.length, found: 0 });
    }
  }
  if (brokenOpenLibrary.length) {
    const hostWorks = openLibraryLoaded || await untilAbort(checkImage(KNOWN_OPEN_LIBRARY_COVER), options.signal).catch(() => null) === 'ok';
    (hostWorks ? missing : report.unanswered).push(...brokenOpenLibrary);
  }
  const total = missing.length;
  options.onProgress?.({ phase: 'searching', done: 0, total, found: 0 });
  for (let done = 0; done < total; done++) {
    if (options.signal?.aborted) { report.stopped = true; break; }
    const book = missing[done];
    const current = await db.books.get(book.id!);
    if (current && (current.cover_url ?? null) === (book.cover_url ?? null)) {
      try {
        // One failed load can be a blip in the connection: only a cover that fails twice is given up.
        const again = current.cover_url ? await untilAbort(checkImage(current.cover_url), options.signal) : 'broken';
        const answer = again === 'ok' ? null : again === 'unknown' ? 'unanswered' : await untilAbort(findCover(current, { check: checkImage, beforeApple: () => beforeApple(options.signal) }), options.signal);
        if (options.signal?.aborted) { report.stopped = true; break; }
        if (answer && typeof answer === 'object') {
          const saved = await saveCover(current.id!, answer.url, current.cover_url ?? null);
          if (saved) { report.found.push(saved); options.onSaved?.(saved); }
        } else if (answer) report[answer].push(current);
      } catch { if (!options.signal?.aborted) report.unanswered.push(current); }
    }
    options.onProgress?.({ phase: 'searching', done: done + 1, total, found: report.found.length });
  }
  if (options.signal?.aborted) report.stopped = true;
  return report;
}
