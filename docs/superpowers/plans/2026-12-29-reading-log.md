# Reading log Implementation Plan

**Goal:** Remember every progress update with its date, and use that to say when the current book will be done, how much was read this week, and on how many days in a row.

**Architecture:** The API notices when a save moves a book's page and writes a row in a new table, so every device and every way of saving counts and the reader does nothing new. The client fetches those rows and works out days, week, streak and estimate in one pure module.

**Tech stack:** Express 4 + better-sqlite3 + `node:test`; React 18 + Vitest. No new dependencies. One new table; nothing existing changes, so going back to 3.11.0 stays possible.

## Owner's decisions
- Wants: "At this pace you'll finish around 12 January" on Home; pages read this week and a streak in days; a real picture of when they read.
- Nothing extra to do: moving the page slider is the log.
- One reader. Keep the "Quiet shelf" look: plain, few words, gold only for progress.

## Calls made here (the owner can change them)
- Updates to one book less than 30 minutes apart are one reading session. Dragging the slider about, or Undo, leaves no trace.
- The first page saved counts from the beginning when the book was started in the last 14 days. On a book that has been under way longer it is only a starting point, not pages read that day.
- Going back to an earlier page takes pages off the days they were wrongly counted on, latest first. No day is ever negative.
- Marking a book finished counts the pages left, when the finish date is today or yesterday.
- A streak is days in a row with pages read, ending today or yesterday.
- Weeks start on Monday. Days are the phone's days, not the server's.
- Signed out (offline mode) there is no log; the estimate still works from the start date.

## Global constraints
- Saving progress must never fail or get slower for the reader because of the log beyond one extra row in the same transaction.
- The log endpoint failing hides the week and the streak; it never shows an error or blocks a screen.
- Tests never touch the network. Write the failing test first. Match the code around you; comments only where the reason isn't obvious. Don't touch `.audits/`. No AI attribution. Don't push.

---

### Task 1: The API keeps the log

**Files:** create `api/src/shared/readingLog.ts` + `api/test/readingLog.test.ts`; modify `api/src/index.ts`; route tests in `api/test/api.test.ts`.

Table, created next to the others in `index.ts`:
```sql
CREATE TABLE IF NOT EXISTS reading_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, book_id INTEGER NOT NULL,
  from_page INTEGER, to_page INTEGER NOT NULL,
  at TEXT NOT NULL, last_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reading_log_user_at ON reading_log(user_id, at);
```
`at` is when the session's first update was saved, `last_at` its latest, both UTC as `datetime('now')` writes them.

**Produces:** `logProgress(db, before: BookRow, after: BookRow, now?: Date): void`
- Where a book stands: its `current_page`; for a finished one its `pages` when `date_finished` is no more than one day away from `now`'s UTC date, else unknown.
- Nothing is written unless `before` or `after` is `reading`, both pages are known and they differ; nor when a finished book starts to be read again (`past_reads` changed), nor on a move to `planned`.
- Progress that was cleared is written as page 0. Setting a page again, however much later, continues that row: the two are one correction, dated when the page was set.
- If the book's latest row has `to_page` equal to the old page and a `last_at` under 30 minutes ago, that row moves to the new page (and is deleted when that brings it back to its own `from_page`). Otherwise a new row, `from_page` null when there was no old page.

Call it from PATCH and PUT, in one `db.transaction` with the UPDATE. Not from the cover-only PATCH, not from POST. `DELETE /api/books/:id` also deletes the book's rows (same transaction, only when the book was the user's).

`GET /api/reading-log` (signed in): the user's rows of the last 400 days, oldest first, as `[{ book_id, from_page, to_page, at }]`, `at` as ISO with `Z`.

Tests: page 10→30 writes one row; 30→45 ten minutes later extends it; 31 minutes later adds a row; an Undo within the session removes it; first page has a null `from_page`; finishing today logs up to `pages`, finishing with a date last month logs nothing; undoing the finish restores the row; start of a re-read logs nothing; editing notes or the cover logs nothing; another user's log is never returned; deleting a book removes its rows; without sign-in 401; a database from 3.11.0 opens and gets the table.

### Task 2: Days, week, streak, estimate

**Files:** create `client/src/lib/readingLog.ts` + test, `client/src/lib/useReadingLog.ts`; modify `client/src/lib/auth.ts` (`fetchReadingLog()`).

**Produces:**
```ts
export interface LogEntry { book_id: number; from_page: number | null; to_page: number; at: string }
/** Pages read per local day ("2026-12-29"), only days with any. */
export function pagesByDay(entries: LogEntry[], books: Book[]): Map<string, number>
export function weekOf(days: Map<string, number>, today: string): number[]   // 7 values, Monday first
export function dayStreak(days: Map<string, number>, today: string): number
export function longestStreak(days: Map<string, number>): number
export function finishEstimate(book: Book, entries: LogEntry[], today: string): { perDay: number; date: string } | null
```
- `finishEstimate`: needs `status` reading, `pages`, and a `current_page` below it. Entries before `date_started` belong to an earlier read and are ignored. With entries, but none in the last 14 days (today included): null (it has stalled). A book started in those 14 days, or whose log is too young to tell: pace = `current_page` / days since the start, inclusive, from the third day on. Otherwise pace = pages read in the window / 14, or / days since the first entry when there are no older ones or the last older one is 14 days or more before it (back after a pause: null until the third day). Below 1 page a day or more than 365 days away: null. `date` = today + ceil(pages left / pace); `perDay` rounded.
- Day arithmetic must survive the clock change (use local calendar dates, not 86 400 000 ms steps on local midnights).
- `useReadingLog(books: Book[], enabled: boolean): LogEntry[]`: fetches when enabled and signed in, and again only when a book's page, status or the set of books changes, not on every background sync. Keeps the last answer when a fetch fails; empties on sign-out; ignores a late answer.

### Task 3: Showing it

**Consumes:** everything Task 2 produces, as committed in `client/src/lib/readingLog.ts` and `useReadingLog.ts`. `App.tsx` calls `useReadingLog(books, true)` once and passes the entries down as `log: LogEntry[]`; days come from `localDateISO()`.

**Files:** create `client/src/components/ReadingWeek.tsx`, `.css`, `.test.tsx` (the "This week" block and the "Reading days" sheet), `FinishEstimate.tsx` + test (the one line, used by Home and the book's page); modify `Dashboard.tsx/.css`, `BookPage.tsx/.css`, `Stats.tsx/.css`, `App.tsx`, `README.md`; tests beside each.

- Home, under the slider of the book in progress, and on the book's page under its slider: one quiet line (13px, `--text2`): "About 23 pages a day · finish around 12 January". Day and month as in the rest of the app (`en-GB`); the year only when it isn't this year. "tomorrow" when that's the date. Nothing when there is no estimate. It must not make the page jump while the slider moves: it follows the saved page.
- Stats, between the three numbers and "Pages by month": heading "This week", a readout "84 pages · 5 days in a row" ("1 page", "1 day"; the streak part left out below 2), and seven bars, M T W T F S S, built like `PagesByMonth` (tap a day: the readout shows that day, e.g. "Tuesday · 31 pages"; tap again: back). Days still to come are faint. With no log yet: the heading and "Move the page slider as you read, and your week shows up here."
- A row "Reading days" with the current streak ("5 days", "—" when 0) in the list of rows, above "Pace". It opens a `BottomSheet` "Reading days": a grid of the last 12 weeks (columns are weeks, oldest left; rows Monday to Sunday; four steps of gold by pages, `--fill-2` for none, today outlined), under it "Longest streak: 9 days", and the weeks with their pages, newest first ("22 – 28 December · 84 pages"). The grid is one image for screen readers with a text summary; the list carries the numbers.
- "Pace" and the monthly "Streak" stay as they are.
- README: one line in the features.

## Review focus
- Pages counted twice, or a wrong day because of time zones or the clock change.
- A saved page lost or refused because of the log.
- An estimate that is silly on the first days, after a pause, or near the end.
- Undo, clearing progress, re-reads, a change of page count, finishing with an old date.
- Another user's data.
