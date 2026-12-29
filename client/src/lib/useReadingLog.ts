import { useEffect, useState } from 'react';
import type { Book } from '../types';
import { fetchReadingLog, isLoggedIn } from './auth';
import type { LogEntry } from './readingLog';

export default function useReadingLog(books: Book[], enabled: boolean): LogEntry[] {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const signedIn = isLoggedIn();
  const signature = books.map(book => `${book.id}:${book.status}:${book.current_page ?? ''}`).sort().join('|');

  useEffect(() => {
    if (!signedIn) {
      setEntries([]);
      return;
    }
    if (!enabled) return;
    let active = true;
    void fetchReadingLog().then(rows => { if (active) setEntries(rows); }).catch(() => {});
    return () => { active = false; };
  }, [enabled, signedIn, signature]);

  return entries;
}
