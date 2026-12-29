import type Database from 'better-sqlite3';

export interface BookRow {
  id: number;
  user_id?: number;
  status: string;
  current_page: number | null;
  pages: number | null;
  date_finished: string | null;
  past_reads?: string | null;
}

/** Where a book stands, or undefined when a finish says nothing about pages read around now. */
function pageOf(book: BookRow, now: Date): number | null | undefined {
  if (book.status !== 'finished') return book.current_page;
  const finish = Date.parse(`${book.date_finished}T00:00:00Z`);
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.abs(finish - today) <= 86_400_000 ? book.pages ?? undefined : undefined;
}

function sqliteTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Remembers a move of the reading position. Moves less than half an hour apart are one session, and a session
 * that ends where it began is forgotten, so Undo leaves nothing behind. Progress that was cleared is page 0
 * until a page is set again: together, however far apart, they are one correction of the page before.
 */
export function logProgress(db: Database.Database, before: BookRow, after: BookRow, now = new Date()): void {
  if (before.status !== 'reading' && after.status !== 'reading') return;
  if (after.status === 'planned') return;
  // Reading it again starts from nothing; the pages of the read before stay.
  if (before.status === 'finished' && before.past_reads !== after.past_reads) return;
  const from = pageOf(before, now);
  const to = pageOf(after, now);
  if (from === undefined || to === undefined || from === to) return;

  const time = sqliteTime(now);
  const latest = db.prepare(`SELECT id, from_page, to_page, last_at FROM reading_log
    WHERE user_id=? AND book_id=? ORDER BY id DESC LIMIT 1`).get(after.user_id, after.id) as {
      id: number; from_page: number | null; to_page: number; last_at: string;
    } | undefined;
  const elapsed = latest ? now.getTime() - Date.parse(`${latest.last_at.replace(' ', 'T')}Z`) : Infinity;
  const sameSession = latest?.to_page === (from ?? 0) && elapsed >= 0 && elapsed < 30 * 60 * 1000;
  const setAgain = from === null && latest?.to_page === 0;
  if (latest && (sameSession || setAgain)) {
    if (to === latest.from_page) db.prepare('DELETE FROM reading_log WHERE id=?').run(latest.id);
    else db.prepare('UPDATE reading_log SET to_page=?, at=CASE WHEN ? THEN at ELSE ? END, last_at=? WHERE id=?')
      .run(to ?? 0, sameSession ? 1 : 0, time, time, latest.id);
    return;
  }
  db.prepare(`INSERT INTO reading_log (user_id, book_id, from_page, to_page, at, last_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(after.user_id, after.id, from, to ?? 0, time, time);
}
