# Re-reads, format, series, community ratings, tags, year in review

Date: 2026-12-14. Branch: `feature/reading-depth` (from master after v3.7.0).
Owner asked for items 2–5 of the Goodreads comparison: (2) re-reads + format, (3) series + community ratings, (4) year in review, (5) custom tags.

## Design decisions (fixed — do not change without asking)

**Everything is extra fields on a book row.** The client is server-first with a Dexie (IndexedDB) offline copy, a sync queue (`client/src/lib/sync.ts`) and JSON export/import. New data rides along as book fields so sync, offline use and export need no new tables or endpoints.

New book fields (API, SQLite, `client/src/types.ts` `Book`, Dexie, export/import):

| field | type | rules |
|---|---|---|
| `format` | `'paper' \| 'ebook' \| 'audio' \| null` | anything else → null |
| `series` | `string \| null` | sanitised like title, max 200 chars, empty → null |
| `series_index` | `number \| null` | 0–999, up to one decimal (e.g. 1.5); invalid → null |
| `tags` | `string[]` | stored as JSON text; each tag trimmed, lower-cased, sanitised, 1–40 chars; dedupe; max 20 tags; never null in API output (`[]`) |
| `past_reads` | `{ date_started: string\|null, date_finished: string, rating: number\|null }[]` | stored as JSON text; earlier completed reads of the same book; dates via `safeDate`, `date_started <= date_finished`, rating 1–5 or null; drop invalid entries; max 50; sorted by `date_finished` ascending; `[]` when empty |

The book row keeps holding the **current/latest** read (status, dates, rating, current_page). "Read again" moves the current read into `past_reads` and restarts.

**Counting rules**
- A *read* is: the current row if `status='finished'` with a `date_finished`, plus every `past_reads` entry.
- Reads count for: books per month, pages per month (each read counts the book's pages), the yearly reading goal progress, reading calendar/streaks, pace stats (where both dates exist), the timeline, and year in review.
- Distinct books count for: `total_finished`, "Finish N books" achievements, genre distribution, avg rating (current rating only).
- New stat `total_reads` (number of reads) and `rereads_count` (number of `past_reads` entries in total).
- Server (`/api/stats`, SQL) and client (`computeStats` in `client/src/lib/db.ts`, used offline) must agree. In SQL build a `reads` CTE: current finished rows `UNION ALL` `json_each(past_reads)` rows, and drive the per-read stats from it.

**Community ratings** use the existing client-side `fetchWorkRatings(openlibrary_key)` in `client/src/lib/openLibrary.ts` (6 h cache). No server work — the owner doesn't want extra server CPU.

**Series auto-fill** is best-effort from Open Library edition/work data during ISBN/title lookup (`series` strings like `"Dune Chronicles ; 1"` or `"Harry Potter #3"` → name + index). The user can always edit it. Never block a save on it.

**Year in review** is computed entirely on the client from the local book list (no new endpoint).

**Looks**: follow the glass design system in `client/src/index.css` (tokens `--font-ui`, `--font-display`, `--r-*`, `--glass-*`, `--fill-*`, classes `glass-card`, `glass-panel`, `btn-gold`, `btn-ghost`, `segmented`, `badge-*`, `section-title`). Sentence case, no monospace, no uppercase-tracked labels except `section-title`. Light and dark themes must both work.

## Phase A — data layer (Codex)

### Task A1: API fields and validation
Files: `api/src/index.ts`, `api/test/api.test.ts` (+ `helpers.ts` if needed).
- Migrations: `ALTER TABLE books ADD COLUMN` for `format TEXT`, `series TEXT`, `series_index REAL`, `tags TEXT NOT NULL DEFAULT '[]'`, `past_reads TEXT NOT NULL DEFAULT '[]'` (same try/catch pattern as existing migrations).
- Accept and validate the fields per the table in POST `/api/books`, PATCH and PUT `/api/books/:id` (PATCH: only change fields that are present, like the others). Add small pure helpers (`cleanFormat`, `cleanSeriesIndex`, `cleanTags`, `cleanPastReads`).
- Every route that returns a book returns `tags` and `past_reads` as parsed arrays (never strings), plus `format`, `series`, `series_index`. A corrupt JSON cell parses to `[]`.
- Done: API tests cover create/patch/put round-trips, validation edge cases (bad format, 21 tags, duplicate/mixed-case tags, past_read with start after finish, bad dates, rating 7), and corrupt JSON → `[]`.
- Test: `cd api && npm test && npx tsc --noEmit`

### Task A2: server stats count reads
Files: `api/src/index.ts`, `api/test/api.test.ts`.
- Implement the counting rules above in `/api/stats` with a `reads` CTE (`json_each`). Add `total_reads` and `rereads_count` to the response.
- Done: tests with a book that has 2 past reads + a current finished read: books_per_month and goal progress count 3 reads in the right months; `total_finished` counts 1; pages_per_month counts pages 3×; achievements "finish N books" use distinct books.
- Test: `cd api && npm test && npx tsc --noEmit`

### Task A3: client data layer
Files: `client/src/types.ts`, `client/src/lib/db.ts`, `client/src/lib/sync.ts` (only if needed), `client/src/lib/auth.ts` (ServerBook mapping, if needed), tests in `client/src/lib/*.test.ts`.
- Add the fields to `Book` (`tags` and `past_reads` optional in the type for old local rows; normalise to `[]` on read) and `Stats` (`total_reads`, `rereads_count`).
- Dexie: add a new `version(3)` only if an index is needed (a `*tags` multi-entry index is fine); upgrade function fills `tags: []`, `past_reads: []` on existing rows.
- `addBook`/`updateBook` client-side sanitisation mirrors the server helpers (put them in one small module, e.g. `client/src/lib/bookFields.ts`, with unit tests).
- `computeStats` follows the counting rules (same results as the server for the same books — add a test that uses the A2 fixture).
- Export includes the new fields; import accepts them (validated) and still accepts old exports without them.
- New helper `startReread(id)` in `db.ts`: pushes `{date_started, date_finished, rating}` of the current finished read onto `past_reads`, then sets `status='reading'`, `date_started=today`, `date_finished=null`, `rating=null`, `current_page=null` — one `updateBook` call so it syncs as a normal edit. Refuses (throws) if the book isn't finished.
- Done: tests for sanitiser, Dexie upgrade defaults, computeStats parity, export/import round-trip with and without new fields, `startReread`.
- Test: `cd client && npx tsc -b && npx vitest run`

## Phase B — UI (two workers in parallel, after Phase A is merged into the branch)

### Task B1: book form, detail sheet, library (worker 1)
Files: `client/src/components/BookForm.tsx`, `BookDetailSheet.tsx`, `BookList.tsx`, `client/src/lib/openLibrary.ts` (series parsing), their tests.
- **Form**: format as a 3-option segmented control (Paper / Ebook / Audio, tap again to clear); series name + number on one row; tags input (chips with ×, type + Enter/comma to add, suggestions from tags already used in the library); all inside the existing "More options" disclosure except format, which sits next to status.
- **Lookup**: when an ISBN/title lookup returns series info, pre-fill series + index (only if the user hasn't typed one).
- **Detail sheet**: show format badge, "Book 2 · Dune Chronicles" line (tap → Library filtered to that series), tags as chips (tap → Library filtered by tag), community rating "★ 4.1 · 2,345 ratings on Open Library" (from `fetchWorkRatings`, hidden if no key/no data, no spinner flash), a "Read again" button for finished books (confirm, then `startReread`), and a "Reading history" list of past reads (dates + rating) when there are any, with "Read 3 times" summary.
- **Library**: add a Tags filter and a Series filter next to Author/Genre (only shown when the library has any); when a series filter is active, sort by `series_index`. Book cards show a small "#2" series index and a ↻ re-read count when > 0.
- Done: component tests for tag input (add, dedupe, remove, suggestion), format toggle, re-read button calls `startReread`, series filter sort. Test: `cd client && npx tsc -b && npx vitest run`

### Task B2: year in review (worker 2)
Files: new `client/src/components/YearInReview.tsx` (+ test), small hook-up in `Dashboard.tsx` and `App.tsx` routing (a full-screen view opened from a "Your 2026 in books →" card on Home; year picker for past years that have reads).
- Content, all from local data via the counting rules: books read (reads), pages, hours of audio not needed; month-by-month bars; top-rated reads; longest and shortest book; fastest read; favourite genre and author; format split (paper/ebook/audio); re-reads; first and last book of the year; a covers mosaic of everything read that year.
- Empty year → friendly empty state. Looks like a polished iOS "year recap": large display numbers in `--font-display`, glass cards, ambient gradient, gentle entrance animation that respects reduced motion.
- Done: test that a fixture library produces the right numbers for a year (including a re-read and a book with no pages). Test: `cd client && npx tsc -b && npx vitest run`

## Phase C — review and release (Claude)
- Fresh strongest-model review of the whole branch diff; fix findings.
- Real-browser check (Chromium + WebKit, 390 and 360 px, light and dark) of: form with format/series/tags, detail sheet with history and community rating, re-read flow end to end (counts move correctly on Home and in Year in review), library filters, export → import round-trip.
- Merge to master, bump add-on version, push, back up and update the Pi only with the owner's go-ahead.

## Amendments after Codex plan critique (2026-12-14) — these override the text above

1. **Offline**: logged-in writes are server-first and throw when the server is unreachable (`db.ts` addBook/updateBook). Keep that: new fields and `startReread` are online-only like every other edit. No new offline queue.
2. **`sync.ts` is required, not optional**: its POST and PATCH payloads enumerate fields explicitly — add the five new fields there so the legacy path doesn't drop them. Conflict policy stays the existing whole-row last-write-wins (single user, accepted); note it in a code comment.
3. **Distinct finished books** = rows with `status='finished'` OR a non-empty `past_reads` (a book being re-read still counts as finished). Applies to `total_finished` and "Finish N books" achievements, server and client.
4. **Home goal**: `Dashboard.tsx` counts finished rows itself (around line 33). Change it to count *reads* finished in the current year via a shared helper (e.g. `readsOf(book)` / `countReadsInYear(books, year)` in `client/src/lib/bookFields.ts`), and use the same helper in `computeStats`, the timeline (`ReadingTimeline.tsx`: list each read under its month, marking re-reads) and later Year in review. `Dashboard.tsx` and `ReadingTimeline.tsx` are added to Task A3's files for this.
5. **Corrupt JSON in SQL**: feed `json_each` with `CASE WHEN json_valid(past_reads) THEN past_reads ELSE '[]' END`; test `/api/stats` with a corrupt cell.
6. **One normaliser at every boundary**: `normalizeBook()` applied to server responses (list, single, create/update results), Dexie reads, and import rows. Dexie `version(3)` is required (same indexes plus `*tags`), with an upgrade that fills `[]` defaults.
7. **Import merge rules**: tags = union (normalised); past_reads = union de-duplicated by `(date_started, date_finished)`; scalar new fields filled only when empty (existing `fillEmptyFields` rule). Offline import runs rows through `normalizeBook()` too.
8. **Export when logged in**: refresh the local cache from the server first (fall back to cache if offline), so an export right after an import or edit is complete.
9. **Parity test** compares server `/api/stats` and client `computeStats` field by field for: `total_finished`, `total_reads`, `rereads_count`, `books_per_month`, `pages_per_month`, goal progress — with cases: past-only book being re-read, read with no start date, zero-day read, book with no pages, corrupt history cell. Existing pre-feature differences in other fields (e.g. pace) are out of scope; don't change them.
10. **History cap**: max 100 `past_reads`; `startReread` and the API refuse to go beyond with a clear error instead of dropping a read.
11. **Series source**: ISBN lookup reads edition/work `series`; for a title-search pick, read series from the work/edition fetch the form already does after selection (`BookForm.tsx` around line 127). Title-search result lists themselves don't need series.
