# Quiet Shelf Implementation Plan

**Goal:** Rebuild the client's shell and screens to the approved "Quiet shelf" design, with a draggable page slider.

**Architecture:** Client only. Shared pieces first (tokens, `Cover`, `ScreenHeader`, `PushScreen`, `BottomSheet`,
`Toasts`, `PageProgress`, `GoalShelf`), then the shell in `App.tsx` and `BottomNav.tsx`, then one screen per task.
After Task 3 the screens touch disjoint files, so Tasks 4 to 7 can run in parallel.

**Tech Stack:** React 18, TypeScript 5.6, Vite 5, plain CSS in `index.css` (Tailwind is imported but not used for
these screens), Vitest + Testing Library + jsdom. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-28-quiet-shelf-design.md` (read it first).
**Mockups (HTML and CSS source to copy sizes from; `Nu` is N px at 390 px wide):**
`$MOCKS/booktracker-directions-2.html` (figure A) and `$MOCKS/booktracker-quiet-shelf-2.html`, where
`MOCKS="/Users/jsr/Library/Application Support/orca/chat-scratch/34b64a56a29d64f94c9ff9001866830e"`.

## Global constraints

- Work in `client/`. Don't touch `api/`, `addon/`, `docs/`, `.audits/`. No new dependencies.
- Styles go in CSS classes, not inline `style`, except values computed at run time. New component styles go in a
  CSS file next to the component (like `BottomNav.css`); shared tokens and primitives stay in `index.css`.
- No emoji in the interface except the award icons in `Achievements.tsx` and the award toast. Icons come from `Icon.tsx`.
- No text smaller than 11px; body 15px; secondary 13px. Touch targets at least 44×44.
- Gold (`--gold`) only for progress, stars, chart bars and the main action.
- Fixed or full-screen layers go through `createPortal` to `document.body`: pages sit inside transformed containers.
- Keep existing behaviour and accessible names unless the plan changes them. Update a test only when the plan
  changes what it checks, and never delete one without a replacement that covers the same behaviour.
- UI copy in English, sentence case, short.
- Commits: author Juan SR, no Co-Authored-By, no AI attribution, no push. One commit per task.
- Verify with `npm test` and `npm run build` in `client/`.

## Review focus

1. No books, or books but none in progress: Home, Library and Stats show a useful next step, not blanks.
2. Missing, broken or 1×1 placeholder cover: the typographic fallback appears at every size.
3. A book with no page count, or no current page: no slider maths on null, no "NaN" or "0 of null".
4. A failed or offline save after a slider drag: the number goes back and the reason is shown.
5. Very long titles, 60+ books, goals of 1, 12, 13, 24, 25 and 100, and more reads than the goal.

---

### Task 1: Tokens, fonts, launch images

**Files:** `client/src/index.css`, `client/index.html`, `client/public/manifest.json`, `client/vite.config.ts`,
`client/src/App.tsx` (theme-color values only), create `client/scripts/generate-splashes.mjs`, `client/public/splashes/*`.

- [ ] Replace the token values. Dark `:root`: `--bg #0b0b0d; --bg2 #161619; --bg3 #1f1f23; --text #f3f2ef; --text2 #a3a2a9;
  --text3 #85848c; --gold #d9b65c; --on-gold #1b1405; --red #ff6b7f; --green #4fd1a1; --fill-1 rgba(255,255,255,.08);
  --fill-2 rgba(255,255,255,.14); --line rgba(255,255,255,.10); --bar rgba(34,34,38,.90)`.
  Light: `--bg #ffffff; --bg2 #ffffff; --bg3 #f4f4f6; --text #17171a; --text2 #5f5e66; --text3 #73727a; --gold #8f6d1c;
  --on-gold #ffffff; --red #cf2436; --green #0b7a55; --fill-1 rgba(20,20,30,.06); --fill-2 rgba(20,20,30,.12);
  --line rgba(20,20,30,.10); --bar rgba(246,246,248,.92)`.
  Keep the older names (`--glass-*`, `--card*`, `--border*`) as aliases of these while screens still use them;
  `--glass-1` becomes `transparent`, `--glass-stroke` becomes `var(--line)`, `--glass-highlight` becomes `none`.
- [ ] Remove `--ambient` and `body::before`. `--font-display` becomes the UI font. Remove the Google Fonts links from
  `index.html` and the two font caches from `vite.config.ts`.
- [ ] Buttons: `.btn-primary` is a flat `--gold` pill with `--on-gold` text, 50px high; add `.btn-quiet` (pill, `--fill-1`,
  `--text`, 44px); `:active` scales to .97 in 100ms. Remove gradients and coloured shadows from every control.
- [ ] `theme-color`, manifest colours and the inline launch style use `#0b0b0d` / `#ffffff`; replace the emoji launch
  screen with a plain background.
- [ ] `generate-splashes.mjs` (sharp, already a dev dependency) writes portrait PNGs, flat background with the 512 icon
  at 22% of the width in the centre, named `splash-{w}x{h}-{dark|light}.png` for: 1170×2532 (390×844@3), 1179×2556
  (393×852@3), 1206×2622 (402×874@3), 1284×2778 (428×926@3), 1290×2796 (430×932@3), 1320×2868 (440×956@3), 1125×2436
  (375×812@3), 1242×2688 (414×896@3), 828×1792 (414×896@2), 750×1334 (375×667@2). Update the `<link>` tags with
  `(prefers-color-scheme: …)` and `(orientation: portrait)`; delete the old files; add `globIgnores: ['**/splashes/**']` to
  the workbox config so they are not precached.
- [ ] `npm test`, `npm run build`, commit `feat(client): quiet shelf tokens and launch images`.

### Task 2: Shared pieces

**Files:** create in `client/src/`: `lib/overlayHistory.ts`, `lib/shelf.ts`, `lib/pageScrub.ts`, `components/Icon.tsx`,
`components/Cover.tsx`, `components/ScreenHeader.tsx`, `components/PushScreen.tsx`, `components/Toasts.tsx`,
`components/PageProgress.tsx`, `components/GoalShelf.tsx`, a `.css` beside each component that needs one, and a test
for each lib and for `Cover`, `PushScreen`, `Toasts`, `PageProgress`, `GoalShelf`, `BottomSheet`.
Rewrite `components/BottomSheet.tsx`. `YearInReview.tsx` uses the new `Cover`.

**Interfaces (produce exactly these):**

```ts
// Icon.tsx: 24px grid, stroke 1.8, round caps; copy the paths from the mockups, draw the rest to match
export type IconName = 'home'|'library'|'discover'|'stats'|'plus'|'user'|'filter'|'more'|'back'|'chevron'|'search'|'scan'|'close'|'check'|'offline'|'star'|'grid'|'list';
export default function Icon(p: { name: IconName; size?: number }): JSX.Element;            // aria-hidden

// Cover.tsx
export function coverAt(url: string, size: 'S'|'M'|'L'): string;  // swaps the size suffix of covers.openlibrary.org URLs, else unchanged
export default function Cover(p: { book: Pick<Book,'title'|'author'|'cover_url'>; className?: string; size?: 'S'|'M'|'L'; label?: boolean }): JSX.Element;
// fills the width of its box at 2:3. alt="" unless label. label=false hides the fallback text (shelf slots).

// ScreenHeader.tsx
export default function ScreenHeader(p: { title: string; actions?: ReactNode }): JSX.Element;
export function HeaderButton(p: { icon: IconName; label: string; onClick: () => void; dot?: boolean }): JSX.Element;

// PushScreen.tsx: full-screen page over the app
export default function PushScreen(p: { open: boolean; onClose: () => void; title?: string; label: string; actions?: ReactNode; children: ReactNode }): JSX.Element | null;

// BottomSheet.tsx
export default function BottomSheet(p: { open: boolean; onClose: () => void; title?: string; children: ReactNode }): JSX.Element | null;

// Toasts.tsx
export interface ToastItem { id: string; message: string; tone?: 'neutral'|'error'; action?: { label: string; onClick: () => void }; duration?: number /* ms, 0 stays until closed; default 5000 */ }
export default function Toasts(p: { items: ToastItem[]; onDismiss: (id: string) => void }): JSX.Element | null;

// PageProgress.tsx
export default function PageProgress(p: { book: Book; onSave: (page: number | null) => Promise<void>; onFinish?: () => Promise<void> }): JSX.Element;

// lib/pageScrub.ts
export function pageAt(startPage: number, dx: number, trackWidth: number, max: number): number; // rounded, clamped 0..max; trackWidth 0 → startPage

// lib/shelf.ts
export interface ShelfLayout { covers: number; empty: number; bar: boolean }
export function shelfLayout(reads: number, goal: number): ShelfLayout;

// GoalShelf.tsx
export default function GoalShelf(p: { books: Book[]; year: number; goal: number }): JSX.Element;
```

- [ ] `shelfLayout` tests: `(7,12)→{7,5,false}`, `(0,1)→{0,1,false}`, `(14,12)→{14,0,false}`, `(13,24)→{13,11,false}`,
  `(3,25)→{3,0,true}`, `(40,100)→{12,0,true}`, `(30,12)→{24,0,false}` (the last 24 reads). Implement.
- [ ] `pageAt` tests: `(148,0,328,272)→148`, `(148,328,328,272)→272`, `(148,-328,328,272)→0`, `(100,10,0,272)→100`,
  `(0,1.2,328,272)→1`. Implement.
- [ ] `overlayHistory.ts`, exactly this logic (it survives StrictMode's double mount and nested screens):

```ts
interface Entry { onBack: () => void }
const stack: Entry[] = [];
let pendingBack = 0;
let listening = false;

function onPop(e: PopStateEvent) {
  const depth = Number(e.state?.overlay ?? 0);
  while (stack.length > depth) stack.pop()!.onBack();
}

/** Registers an open screen with the browser history. Returns a release for closing it any other way. */
export function pushOverlay(onBack: () => void): () => void {
  if (!listening) { window.addEventListener('popstate', onPop); listening = true; }
  const entry: Entry = { onBack };
  stack.push(entry);
  const state = { ...history.state, overlay: stack.length };
  if (pendingBack > 0) { pendingBack--; history.replaceState(state, ''); } else history.pushState(state, '');
  return () => {
    const i = stack.indexOf(entry);
    if (i < 0) return; // already closed by Back
    stack.splice(i, 1);
    if (pendingBack++ === 0) setTimeout(() => { const n = pendingBack; pendingBack = 0; if (n) history.go(-n); }, 0);
  };
}
```

  Tests: Back closes only the top of two; closing by the app moves history back once; release then push in the same tick
  leaves one entry; Back after release does not call `onBack` again.
- [ ] `PushScreen`: portal, `role="dialog"`, `aria-modal`, `aria-label={label}`, z-index 210, own scroll with
  `overscroll-behavior: contain`, sticky 52px bar with a back `HeaderButton` ("Back") left and `actions` right, `title` as an
  h1 under it when given. Enters from the right (350ms `--ease-out`), the back button plays the exit (280ms) and then calls
  `onClose`; Back from history calls `onClose` at once with no exit animation, since iOS already animated the swipe. Focus
  moves to the screen on open and returns to the opener on close. Escape closes the top one only. Uses `pushOverlay`.
- [ ] `ScreenHeader`: a sticky bar (`top: 0`, full bleed, height `var(--header-pad-top)` + 52px, z-index 100) whose
  background and small centred title are invisible at rest and fade in once the 33px/700 h1, which sits on the same row,
  has scrolled under it (IntersectionObserver, guarded for jsdom). At full opacity the bar's top is exactly `--bg`; reuse
  the fade of the old `.site-top::before`. The h1 is the only heading; the small title is `aria-hidden`. It renders
  `<SyncStatus/>` before `actions`.
- [ ] `BottomSheet` rewrite: portal, `role="dialog"`, `aria-modal`, z-index 300, real slide in and out (today it unmounts at
  once and its start transform is invalid), drag down from the handle or from scrolled-to-top content follows the finger
  1:1 and closes on more than 80px or a flick over 0.5px/ms, else springs back; backdrop tap and Escape close; focus moves
  in and back; max width 560px, centred on wide screens.
- [ ] `Toasts`: portal, above `--above-nav`, z-index 400, `role="status"` (`alert` for errors), close button, auto-dismiss,
  pauses while hovered or focused.
- [ ] `Cover`: `<img loading="lazy">`; falls back on error or when `naturalWidth <= 1`. The fallback is a flat muted colour picked
  from six by a hash of the title, with title (600) and author, clipped. Tests: no URL, error, 1×1, `coverAt` for `-M.jpg`,
  `-S.jpg`, a foreign URL.
- [ ] `PageProgress`: the number (30px/600, tabular) is a button "Page 148 of 272, edit"; it swaps in place for a numeric input
  labelled "Current page" (Enter or blur saves, Escape cancels, not a positive whole number → "Enter a page from 1 to 272").
  `of 272` in `--text2`; with no current page the number reads "–". The slider: 44px tall strip, 4px track, 22px thumb,
  `touch-action: pan-y`, pointer capture, starts after 6px of horizontal movement, uses `pageAt` from the page shown at grab,
  taps do nothing, `pointercancel` restores. Page 0 saves `null`. `role="slider"` labelled "Reading progress" with
  `aria-valuetext` "Page 148 of 272"; arrows ±1, PageUp/PageDown ±10, Home, End; keyboard changes save 600ms after the last key or
  on blur. After release it keeps showing the new page until the prop catches up; a rejected save restores the old page and
  shows the message in `role="alert"`. "Mark as finished" (`.btn-primary`) shows when `current_page >= pages`.
  Tests: drag saves once on release with the right page; a tap and a cancelled pointer save nothing; failure restores and
  explains; typed page saves; no `pages` → no slider; null `current_page`; keyboard; dragging to 0 saves null.
- [ ] `npm test`, `npm run build`, commit `feat(client): shared pieces for quiet shelf`.

### Task 3: Shell

**Files:** `App.tsx`, `BottomNav.tsx`, `BottomNav.css`, `SyncStatus.tsx`, `index.css`, create `components/AccountSheet.tsx`,
`components/Stats.tsx`, rename `BookDetailSheet.tsx` → `BookPage.tsx` (and its test), `BookForm.tsx` (Scan button only),
`scripts/pwa-check.mjs` if a selector changes.

- [ ] `type Page = 'dashboard'|'books'|'recommendations'|'stats'`. Remove the logo header, the tools menu, all banners and the FAB.
- [ ] `BottomNav` gets `onAdd: () => void`: a fixed `.tab-dock` holds the capsule (`flex: 1`, keeps the lens and its gestures)
  and a 62px round `--gold` button (`title="Add book"`, `aria-label="Add book"`). Both 62px high, 8px apart, 14px side margins,
  max width 520px. Four items with the new icons. Active colour is `--text`, not gold. Lens measurements stay relative to the capsule.
- [ ] `SyncStatus` renders nothing while synced or syncing; offline or error shows the `offline` icon button with the existing details.
- [ ] `AccountSheet` (`{ open, onClose, username, theme, onTheme, onExport, onImport, onChangePassword, onLogout }`): username or
  "On this device", last sync, a Dark/Light segmented control, then rows Export, Import, Change password, Log out (red).
- [ ] Toasts replace the banners: errors (stay), "Update ready" + Update, "Imported 12 books, skipped 3", "Importing…" (stays while
  importing), install hint on iOS ("Add to your Home Screen from the Share menu", remembers dismissal as today).
- [ ] `saveProgress(book, page)`: `updateBook(id, { current_page: page })`, refresh books, toast "Page 163" (or "Progress cleared") with
  Undo restoring the previous value; a second save replaces the toast. `finishBook(book)`: status and local date, refresh books
  and stats, toast "Finished *title*" with Undo restoring status, `date_finished` and `current_page`. `startReading(book)`:
  status `reading`, `date_started` today when empty.
- [ ] `BookPage` renders inside `PushScreen` from `App`; `detailBook` is looked up by id in `books` so it is never stale.
- [ ] Props the screens receive (screens may ignore some until their task):

```ts
Dashboard: { books: Book[]; readingGoal: number; onSaveGoal(goal: number): Promise<void>; onAddBook(): void; onBookClick(b: Book): void;
  onSaveProgress(b: Book, page: number | null): Promise<void>; onFinishBook(b: Book): Promise<void>; onOpenLibrary(status?: Book['status']): void;
  onOpenStats(): void; onOpenAccount(): void }
BookList: { books; onDelete(id); onOpenDetail(b); onRefresh?(); onAddBook(): void; initialFilter?: { key: number; series?: string; tag?: string; status?: Book['status'] } | null }
Stats: { stats: Stats | null; books: Book[]; readingGoal: number; onBookClick(b: Book): void; onOpenYearReview(year: number): void; onOpenAccount(): void; onAddBook(): void }
BookPage: today's props without onClose, plus onSaveProgress(page: number | null): Promise<void>, onMarkFinished(): Promise<void>, onStartReading(): Promise<void>
Recommendations: today's props plus onOpenAccount(): void
```

- [ ] The Add form: Scan button (`scan` icon, "Scan barcode") beside the title search closes the form and opens the scanner;
  closing the scanner without a result reopens the form. On phones the modal is a sheet from the bottom, full height less
  the safe area, with Cancel left, title centre.
- [ ] `Stats.tsx` for now: `ScreenHeader` plus today's Achievements and Timeline, so nothing is unreachable between tasks.
- [ ] `npm test`, `npm run build`, `npm run check:pwa` (Node 20), commit `feat(client): four tabs, large titles, account sheet and toasts`.

### Task 4: Home
**Files:** `Dashboard.tsx`, `Dashboard.css`, `Dashboard.test.tsx`.
- [ ] Build figure A with `PageProgress` in place of the bar and button: hero row, then the slider strip at full width.
- [ ] Hero is the `reading` book with the newest `updated_at` (server uses a space, local an ISO `T`; normalise before comparing).
- [ ] Up next: planned books by `created_at`, three across at 390px, sideways scroll with snap when there are more; heading opens Library on Planned.
- [ ] Goal: heading is the year, "7 of 12 books" is a button that opens the goal dialog (label "Yearly reading goal" kept), `GoalShelf` below opens Stats.
- [ ] Empty states: no books → one line and an "Add your first book" button; none in progress but planned → "Pick your next book" above Up next.
- [ ] Tests: hero choice, slider save goes to the right book, other rows, both empty states, goal validation (existing test adapted), dialogs portal to body.
- [ ] Commit `feat(client): home`.

### Task 5: Library
**Files:** `BookList.tsx`, `BookList.css`, `BookList.test.tsx`, `SwipeableCard.tsx` (styles only).
- [ ] Header with the filter button; dot when a sort, author, genre, series or tag is set. Search, then text tabs (All, Reading, Planned,
  Finished, and Abandoned when there are any) with a gold underline on the active one.
- [ ] Filter sheet: view (Covers / List, remembered in `localStorage` `booktracker_library_view`), Sort, Author, Genre, Series, Tag with today's
  labels, and Clear. Series filter keeps its reading-order sort.
- [ ] Cover grid: 3 columns under 480px, `repeat(auto-fill, minmax(120px, 1fr))` above. Each cell is one button named "title, author".
  In All, reading books first, then the chosen sort. List view keeps swipe actions, with rows instead of cards.
- [ ] While narrowed show "1 of 2" and Clear. Empty library → "Add your first book" button; no match → "No books match" and Clear.
- [ ] Existing tests adapted (the filters now sit in the sheet), plus: view is remembered, All order, one accessible button per book.
- [ ] Commit `feat(client): library as a shelf of covers`.

### Task 6: Book page
**Files:** `BookPage.tsx`, `BookPage.css`, `BookPage.test.tsx`.
- [ ] Layout from the mockup. ••• opens a `BottomSheet` with Edit and Delete. Main action: reading → `PageProgress` and a quiet "Mark as finished";
  planned → "Start reading"; abandoned → "Pick it up again"; finished → stars and a quiet "Read again".
- [ ] Facts as one text line ("272 pages · Fantasy · English · Paper"), dates on the next. Series link, tags, Open Library rating, reading history with
  removal, notes ("Add a note" opens Edit), description with "More" past 400 characters, more by the author using `Cover`.
- [ ] Existing tests adapted; plus each status's main action, and Delete still confirms.
- [ ] Commit `feat(client): book page`.

### Task 7: Stats
**Files:** `Stats.tsx`, `Stats.css`, `Stats.test.tsx`, `Achievements.tsx`, `Charts.tsx`, `ReadingTimeline.tsx`, `StatDetail.tsx`.
- [ ] Layout from the mockup, for the current year, with `computeYearReview` for its numbers. If this year has no reads, show the latest year that has.
- [ ] The three numbers and the Pace and Streak rows open `StatDetail` in a `BottomSheet`. Year in review, Awards ("13 of 38"), All charts and
  See all (timeline) open; the last three in `PushScreen`. Pages by month: 12 bars, letters under, value read out per bar, months without pages empty.
- [ ] Awards: the count, then the two closest to unlocking, then the categories as plain rows. No stat tiles, charts or per-award colours.
- [ ] Timeline: month headings, rows with covers, "Re-read" as plain secondary text. Rows open the book.
- [ ] Charts: single gold series, neutral grid; genre chart as sorted horizontal bars.
- [ ] Tests: year fallback, numbers for a year with a re-read, each row opens its screen, award order, empty library.
- [ ] Commit `feat(client): stats in one place`.

### Task 8: Discover, form, sign-in and leftovers
**Files:** `Recommendations.tsx`, `BookForm.tsx`, `TitleSearch.tsx`, `AuthScreen.tsx`, `YearInReview.tsx`, `BarcodeScanner.tsx`, `SkeletonCard.tsx`,
`PullToRefresh.tsx`, `AchievementConfetti.tsx`, `index.css`, `README.md` screenshots section only if a tab name is wrong.
- [ ] Discover: `ScreenHeader`, search, text-only segments, covers with title and author under them, add button per cover.
- [ ] Form: no emoji in Status, `.input-field` for every field, errors in `--red`, submit bar pinned.
- [ ] Skeletons match the new Home and Library. Remove unused CSS and every alias token no longer referenced.
- [ ] `grep` finds no emoji outside the award icons, no `rgba(201,168,76`, no `#c9a84c`, no `Libre Baskerville`.
- [ ] Commit `feat(client): discover, form and sign-in in the new look`.

### Task 9: Check in a real browser, then final review
- [ ] Playwright WebKit at 390×844 and 320×568, Chromium at 1280×800, dark and light: every screen, sheet and empty state; slider drag, tap-to-type,
  Undo, failed save; Back closes one layer; long titles, 60+ books, no covers; nothing behind the tab bar; accesslint on every screen.
- [ ] Fresh review on the strongest model over the whole branch; fix; merge to master locally. No release without the owner.
