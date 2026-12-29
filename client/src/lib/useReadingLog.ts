import { useEffect, useState } from 'react';
import type { Book } from '../types';
import { fetchReadingLog, isLoggedIn } from './auth';
import type { LogEntry } from './readingLog';

const KEY = 'booktracker_reading_log';

/** The last answer, so the numbers are there at once on launch and without a connection. */
function savedLog(): LogEntry[] | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return Array.isArray(saved) && saved.every(entry => typeof entry?.at === 'string') ? saved : null;
  } catch { return null; }
}

/** The reading log, or null when there is none to show: signed out, or no answer yet. */
export default function useReadingLog(books: Book[], enabled: boolean): LogEntry[] | null {
  const signedIn = isLoggedIn();
  const [entries, setEntries] = useState(() => (signedIn ? savedLog() : null));
  const signature = books.map(book => `${book.id}:${book.status}:${book.current_page ?? ''}`).sort().join('|');

  useEffect(() => {
    if (!signedIn) {
      setEntries(null);
      localStorage.removeItem(KEY);
      return;
    }
    if (!enabled) return;
    let active = true;
    void fetchReadingLog().then(rows => {
      if (!active) return;
      setEntries(rows);
      try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch { /* No room: the next launch waits for the answer. */ }
    }).catch(() => {});
    return () => { active = false; };
  }, [enabled, signedIn, signature]);

  return entries;
}
