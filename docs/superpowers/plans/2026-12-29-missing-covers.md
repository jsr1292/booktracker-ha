# Missing covers Implementation Plan

**Goal:** Books already on the shelf, and books added from anywhere, get a cover from every source instead of only the one saved with them.

**Architecture:** One client function, `findMissingCovers`, checks which covers really load, asks the sources in `ORDER.cover` for the rest, verifies each candidate image, and saves only the cover. A button in the account sheet runs it over the whole library; the same function runs silently for each newly added book. All work is on the phone except Google lookups, which the API already proxies.

**Tech stack:** React 18 + Vitest; Express 4 + `node:test`. No new dependencies. No database change.

## Owner's decisions
- A "Find missing covers" button, not an automatic run at every launch.
- Order: Open Library, Apple, Google (only with a key). `ORDER.cover` already says so.
- Only the cover changes. Afterwards the app says how many it found and which books still have none.
- Books added from Discover or an author's other books get the same search.

## Global constraints
- A cover that loads is never replaced. "Couldn't check" (offline, timeout, a source or image service down) is never treated as "broken" or "no cover exists".
- A wrong cover is worse than none: title and author matching goes through `matchesFor` / `sameEdition` in the existing code. Don't loosen them.
- At least 3.1 s between two Apple requests (about 20 a minute allowed).
- Covers saved: Open Library ones by cover id, never by ISBN address (those are rate-limited).
- Tests never touch the network. Write the failing test first. Match the code style around you; comments only where the reason isn't obvious. Don't touch `.audits/`. No AI attribution in anything. Don't push.

## Facts measured on 2026-12-29
- After the review: 2 of 184 real Google covers were exactly 128x170, but none is 57x80 at zoom=5 as well, so the placeholder is told by both sizes. And `covers.openlibrary.org` answers 404 for a cover it doesn't have and 302 for one it has, with CORS allowed, so `checkImage` asks it directly instead of testing one known cover.
- Google answers 200 with a grey "image not available" picture when it has no cover: 128x170 at zoom=1, 57x80 at zoom=5. A real one was 128x198.
- `https://covers.openlibrary.org/b/id/8739161-M.jpg?default=false` is a real cover (180x275); a missing id answers 404, and so does id -1.
- `PATCH /api/books/:id` always bumps `updated_at` (Home uses it to pick the book in progress) and gives a finished book without a date today's date.

---

### Task 1: Save only the cover

**Files:** `api/src/index.ts` (PATCH route), `client/src/lib/db.ts`. Tests: `api/test/api.test.ts`, `client/src/lib/db.test.ts`.

**Produces:** `saveCover(id: number, coverUrl: string, previous: string | null): Promise<Book | null>` in `db.ts`.

- API: when the PATCH body holds `cover_url` and nothing else, update only that column (`WHERE id=? AND user_id=?`), through `safeCoverUrl`, and answer the full book as today. `updated_at`, dates and every other column stay as they were. 404 for another user's book, as today.
- Client `saveCover`: read the book from `db.books`; return null without saving when it is gone or its `cover_url ?? null` is no longer `previous`. Logged in: `updateServerBook(id, { cover_url })`, then `_writes++` and put the answer, as `updateBook` does. Not logged in: update only `cover_url` locally.

Tests: a cover-only PATCH leaves `updated_at` and an empty `date_finished` of a finished book alone (insert that row directly in the database if the API can't create it); a PATCH with cover and title still behaves as before; an http: address is stored as null; `saveCover` sends exactly `{ cover_url }`; it does nothing when the cover changed meanwhile or the book is gone; it works signed out.

### Task 2: Know whether an image is a real cover

**Files:** create `client/src/lib/coverImage.ts` + test; modify `client/src/components/Cover.tsx`.

**Produces:**
- `isRealCover(url: string, width: number, height: number): boolean`: false for width <= 1, and for the two Google placeholder sizes when the host is `books.google.com`.
- `type ImageCheck = 'ok' | 'broken' | 'unknown'`; `checkImage(url: string, ms = 15000): Promise<ImageCheck>` using `new Image()`: loaded and real → ok; loaded and not real, or error → broken; timeout, or an error while `navigator.onLine` is false → unknown.
- Move `coverAt` here from `Cover.tsx` (re-export it from there if tests import it). `checkImage` loads `coverAt(url, 'M')`, the size the shelf shows, so the browser cache serves both.

`Cover.tsx` uses `isRealCover` in `onLoad`, so Google's grey picture gives way to the coloured title cover.

### Task 3: Ask every source for one cover

**Files:** `client/src/lib/bookSources.ts` + test.

**Produces:**
```ts
export type CoverAnswer = { url: string } | 'none' | 'unanswered';
export function findCover(
  book: { title: string; author?: string | null; isbn?: string | null; cover_url?: string | null },
  options: { check: (url: string) => Promise<ImageCheck>; beforeApple?: () => Promise<void> },
): Promise<CoverAnswer>
```
Walk `ORDER.cover` and stop at the first candidate whose `check` is ok. Never ask a later source once one is found.
- openLibrary: with an ISBN, `ol.lookupIsbn` kept only if `sameEdition`; then, with an author, every cover among `matchesFor(book, ol.findOpenLibraryWorks(...))`.
- apple: needs an author; `await beforeApple?.()` first, then `findApple`.
- google: only when `config.google`; `lookupGoogleIsbn` kept if `sameEdition`, then `matchesFor(book, searchGoogle(...))`.
- Reuse `ask` and the existing limits. Don't try the same address twice, nor the book's own current one.
- A source that failed, or a candidate whose check is unknown, makes the end result `'unanswered'` instead of `'none'` (a cover found later still wins).

Tests: the order; a broken Open Library image falls through to Apple with its `#apple=` link kept; Google not asked without a key; ISBN edition preferred over the title match; a same-titled book by another author gives nothing; a wrong ISBN (other title and author) is ignored; no author → ISBN only; one source down and the rest empty → 'unanswered'; one source down and another has it → found.

### Task 4: Run it over many books

**Files:** create `client/src/lib/missingCovers.ts` + test.

**Produces:**
```ts
export interface CoverProgress { phase: 'checking' | 'searching'; done: number; total: number; found: number }
export interface CoverReport { found: Book[]; none: Book[]; unanswered: Book[]; stopped: boolean }
export function findMissingCovers(books: Book[], options?: {
  signal?: AbortSignal; onProgress?: (p: CoverProgress) => void; onSaved?: (book: Book) => void;
}): Promise<CoverReport>
```
1. Checking: books without `cover_url` are missing. The others go through `checkImage`, 6 at a time: ok → fine; unknown → unanswered; broken → missing. Before believing that a `covers.openlibrary.org` cover is broken: if none from that host loaded in this run, check the known cover above once; if that isn't ok, all its broken covers are unanswered and stay untouched. `total` counts the books that have a cover to check.
2. Searching: one book at a time. Re-read it from `db.books` first; skip it (in no list) when it is gone or its cover changed. `findCover`, then `saveCover`; null from `saveCover` also means skip. A failed save counts as unanswered. Call `onSaved` with each saved book as it happens.
3. `beforeApple` keeps 3.1 s between Apple requests across all runs (module-level time of the last one; the first doesn't wait). An abort ends the wait at once.
4. An abort stops before the next book, saves nothing more and gives `stopped: true` with what was done so far.
5. Books without an id are ignored.

Tests (fake timers where time matters): covers that load are untouched; the Open Library outage rule, both ways; unknown is never searched; pacing; abort while waiting and between books; the user changing the cover or deleting the book mid-run; a failed save doesn't end the run.

### Task 5: The button, the sheet and new books

**Files:** create `client/src/lib/useMissingCovers.ts`, `client/src/components/CoverSearchSheet.tsx`, `.css`, `.test.tsx`; modify `AccountSheet.tsx`, `App.tsx`, `useToasts.ts` (id `'covers'`), `README.md`. Tests also in `App.test.tsx`.

- Account sheet: a row "Find missing covers" above Export. While a run is on it reads "Finding covers…" with "3 of 12" at the right in `--text2`. Tapping closes the account sheet, opens the cover sheet, and starts a run unless one is on.
- `CoverSearchSheet` uses `BottomSheet`, title "Missing covers":
  - checking: "Checking your covers", a thin bar (gold fill on `--line`), "34 of 120".
  - searching: "Looking for covers", the bar, "3 of 12 books · 2 found".
  - both: small text "You can close this. It carries on while the app is open." and a quiet button "Stop".
  - finished: "Every book has a cover." when nothing was missing; else "Found covers for 9 of 12 books." (singular: "Found a cover for 1 of 1 book."; the total is found + none + unanswered). Then, when not empty, a list headed "No cover found" and one headed "Couldn't check" with the line "A source didn't answer. Try again later." Each row shows title and author and opens that book's page. Buttons: "Done" (primary) and, when something couldn't be checked, "Try again" (quiet).
  - stopped: "Stopped. Found 2 covers." with "Start again" and "Done".
  - offline when started: "You're offline. Connect and try again."
  - The bar is a `role="progressbar"` with values; only the heading line is a live region, so a screen reader isn't told every step. Rows at least 44px high, long titles wrap, plain tokens from `index.css`, works in both themes.
- Editing a book while a run finds its cover: `handleUpdateBook` leaves `cover_url` out when the form's cover is the one the book had when the form opened, so saving the form doesn't put the old one back.
- `useMissingCovers` holds the run in `App`, so closing the sheet doesn't stop it. Each saved book goes on screen through `applyBook`. At the end with covers found: `onBookChange()` and refresh the books. If the sheet is closed when it ends, a toast "Found 9 covers" / "No new covers found" with the action "Show". Signing out or an expired sign-in aborts it and clears the state.
- New books: after `createBook` in `handleCreateBook` and `handleRecommendationQuickAdd`, run `findMissingCovers([created])` in the background with `applyBook`; the form closes at once as today, and errors are silent. Also abort these on sign-out.
- README: say in the features that covers missing or broken are looked up in Open Library, Apple Books and Google Books, for new books and from the account screen.

## Review focus
- A good cover replaced because of a bad connection or an outage.
- A cover of another book, edition of another title, or a series sibling.
- Something the user changed during the run being overwritten.
- Anything besides the cover changing on a saved book.
- Two runs at once, or a run still saving after signing out into another account.
