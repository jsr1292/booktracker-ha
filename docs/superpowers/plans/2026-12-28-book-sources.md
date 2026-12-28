# Book sources Implementation Plan

**Goal:** Ask the best book-data source first for each field, and fall back to weaker ones when it fails or has nothing.

**Architecture:** The API proxies Google Books only, because that needs a secret key. The client calls Apple Books, Open Library and the BNE (Spain's national library) directly, since all three allow it, which keeps work off the Pi. One client module, `bookSources.ts`, holds the order and merges the answers.

**Tech stack:** Express 4 + `node:test`; React 18 + Vitest. No new dependencies. No database change.

## Owner's decisions
- Best source first, weaker ones when it fails. Google is fine if free, with a key.
- Covers: Open Library first; Apple only where Open Library has none, with a link to Apple Books (Apple limits its artwork to promoting store content).
- Discover, community ratings and "More by" stay on Open Library.
- Books already saved are never changed.

## Order (one constant, `ORDER`, in `bookSources.ts`)

| | first → last |
|---|---|
| scan (title, author) | google, openLibrary, bne |
| pages | google, openLibrary, bne |
| language | google, openLibrary, bne |
| cover | openLibrary, apple, google |
| description | apple, google, openLibrary |
| genre | apple, openLibrary, google |
| search by title | apple, google, openLibrary |

## Global constraints
- Without a Google key everything else works, with no error shown.
- The key never reaches the client, a URL, a log line or an error message. Send it in the `X-goog-api-key` header.
- Every source has a 5 s limit, Open Library 10 s (measured: one scan there takes 3–5 s). A slow or failing source counts as "no answer" and never fails the whole lookup.
- `null` or `[]` means every source asked has answered and none has it. If one failed and none has it, throw: the book may well exist.
- Tests never touch the network. Write the failing test first. Commit messages carry no AI attribution. Don't push.

## Review focus
- A same-titled different book (summary, pack, graphic novel, another author) must not supply data.
- What the user typed or edited after picking a result is never overwritten or blanked.
- A slow answer for an earlier pick must not land on a later one.
- Apple answering 403/429 (about 20 calls a minute allowed) must fall through at once.
- An ISBN-10 scan must match a source that lists only the ISBN-13, and the reverse.

---

### Task 1: Google Books proxy (API)
**Files:** create `api/src/shared/googleBooks.ts`, `api/test/googleBooks.test.ts`; modify `api/src/index.ts`, `api/test/helpers.ts` (allow extra env), `api/test/api.test.ts`.

**Produces:**
```ts
export interface GoogleBook { title: string; author: string; pages: number | null; description: string | null;
  language: string | null /* ISO 639-1 */; categories: string[]; coverUrl: string | null; isbn: string | null }
export function sameIsbn(a: string, b: string): boolean            // 10 and 13 digit forms of one ISBN match
export function parseVolume(item: unknown): GoogleBook | null       // null without title or authors; https covers only; sanitize() text
export function createGoogleBooks(o: { key: string; country: string; fetch?: typeof fetch; baseUrl?: string; now?: () => number }):
  { byIsbn(isbn: string): Promise<GoogleBook | null>; search(q: string): Promise<GoogleBook[]> }
```
- `byIsbn` queries `q=isbn:<isbn>` and accepts only a volume whose `industryIdentifiers` hold that ISBN. `search` asks for 8.
- In-memory cache: 24 h, at most 500 entries, oldest dropped. Failures aren't cached.
- Routes, all behind `requireAuth`:
  - `GET /api/lookup/config` → `{ google: boolean, country: string }`
  - `GET /api/lookup/google/isbn/:isbn` → `{ book: GoogleBook | null }`; 400 on a bad ISBN (`safeIsbn`)
  - `GET /api/lookup/google/search?q=` → `{ books: GoogleBook[] }`; 400 unless 3–200 characters
  - Without a key the two Google routes answer 503 `{ error: 'Google Books is not set up' }`; an upstream failure answers 502 `{ error: 'Google Books did not answer' }`.
  - Limit the two Google routes to 60 a minute per IP.
- Env: `GOOGLE_BOOKS_KEY`, `BOOK_STORE_COUNTRY` (two letters, lower-cased, else `es`), `GOOGLE_BOOKS_URL` (tests only, defaults to `https://www.googleapis.com/books/v1/volumes`).
- CSP: `img-src` gains `https://*.mzstatic.com`; `connect-src` gains `https://itunes.apple.com https://catalogo.bne.es`.

**Tests:** ISBN-10/13 equality both ways; a volume with another ISBN is refused; missing pages, cover or language give null; an http cover becomes https; HTML is stripped; the second identical call doesn't fetch; a failed call is retried next time; the timeout rejects. Against the real server with a local stub upstream: the header carries the key and the URL doesn't; 401 without a token; 503 without a key; 502 on an upstream 500, with the key in neither body nor server output; CSP hosts.

### Task 2: Add-on settings and docs
**Files:** `addon/config.json`, `addon/entrypoint.sh`, `addon/README.md`, `README.md`, `SECURITY.md`.
- Options `google_books_key: ""` (schema `password?`) and `book_store_country: "es"` (schema `match(^[a-z]{2}$)?`). Leave `version` alone.
- `entrypoint.sh` exports `GOOGLE_BOOKS_KEY` and `BOOK_STORE_COUNTRY` the way it does `ADMIN_KEY`, and never prints them.
- `addon/README.md`: how to get a free key (Google Cloud project → enable Books API → create API key → restrict it to the Books API → paste into the add-on's settings), what the country does, and what each source sees.
- `README.md` lines 47 and 128 and `SECURITY.md` line 24: name the four sources and say Google needs a key.

### Task 3: Apple and BNE clients
**Files:** create `client/src/lib/appleBooks.ts`, `client/src/lib/bne.ts`, `client/src/lib/bookMatch.ts` and a test file for each; modify `client/src/lib/openLibrary.ts` only to export `MARC_LANG`.
```ts
// bookMatch.ts
export function normalizeTitle(s: string): string                       // no accents, case or punctuation; drops a "(...)" or ": ..." tail
export function sameBook(a: {title: string; author: string}, b: {title: string; author: string}): boolean
// appleBooks.ts
export interface AppleBook { title: string; author: string; description: string | null; genre: string | null; coverUrl: string | null }
export async function searchApple(query: string, country: string, limit?: number): Promise<AppleBook[]>  // throws on failure
export async function findApple(title: string, author: string, country: string): Promise<AppleBook | null>
export function appleGenre(ids: string[]): string | null
export function appleBooksLink(coverUrl: string | null | undefined): string | null
// bne.ts
export interface BneBook { title: string; author: string; pages: number | null; language: string | null }
export async function lookupBne(isbn: string): Promise<BneBook | null>  // throws on failure
```
- `sameBook`: normalised titles equal, and at least one author word of 3+ letters in common. "Gómez-Jurado, Juan" matches "Juan Gómez-Jurado".
- Apple URL: `https://itunes.apple.com/search?term=&country=&media=ebook&entity=ebook&limit=`. Read `trackName`, `artistName`, `description` (HTML → text, `<br>` → newline), `genreIds`, `artworkUrl100`, `trackId`.
- Drop packs, summaries, analyses, study guides, box sets and graphic novels in English and Spanish (`pack`, `resumen`, `guía de lectura`, `estuche`, `novela gráfica`, …) unless the query itself has that word. Strip a trailing "(…)" from the title shown, such as "Reina roja (Antonia Scott 1)".
- Cover: `artworkUrl100` with `100x100bb` → `600x600bb`, plus the fragment `#apple=<country>/<trackId>`. The fragment travels with the cover, so the link needs no database column and goes when the cover is changed. `appleBooksLink` turns it into `https://books.apple.com/<country>/book/id<trackId>`, only for a `*.mzstatic.com` host with a valid fragment.
- After a 403 or 429, `searchApple` rejects without calling Apple for 60 s. Cache answers in memory for the session.
- `appleGenre`: the first id in the listed order that maps. 10063 Science Fiction; 10044, 11002, 11004 Fantasy; 10048 Horror; 9032 Mystery; 9003 Romance; 9008 Biography; 9015, 10080 History; 10091 Philosophy; 10093 Poetry; 9019 Science; 9025, 10119 Self-Help; 9031, 10042, 10049 Fiction. If that gives Mystery or Fiction and the list also has 10048, 10044 or 10063, use that one.
- BNE URL: `https://catalogo.bne.es/view/sru/34BNE_INST?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=5&query=alma.isbn=<isbn>`. Parse with `DOMParser`. Prefer the record whose 020 $a (not $z) is the ISBN. Title 245 $a without a trailing ` :`, ` /` or `.`; author 100 $a turned from "Surname, Name" into "Name Surname"; pages from 300 $a (`646 p.`, `566 páginas`); language from 008 characters 35–37 through `MARC_LANG`. A record without a title is null.

**Tests:** one per rule above, with small inline fixtures.

### Task 4: The order and the merge
**Files:** create `client/src/lib/googleBooks.ts`, `client/src/lib/bookSources.ts` and tests; modify `client/src/lib/auth.ts` (export the three lookup calls), `client/src/api/bookLookup.ts`.
```ts
export const ORDER: { scan, pages, language, cover, description, genre, search }          // readonly arrays, table above
export async function lookupByIsbn(isbn: string): Promise<BookResult | null>
export async function searchByTitle(query: string): Promise<BookResult[]>                  // at most 6
export async function completeBook(picked: BookResult): Promise<BookResult>                // same book, gaps filled, fields by ORDER
```
- `lookupISBN` and `searchBooks` in `bookLookup.ts` keep their names and call these. `BookResult` gains `source: 'google' | 'openLibrary' | 'bne' | 'apple'`.
- `lookupByIsbn`: Google and Open Library together; BNE when neither has the book, or when pages are still missing; then `findApple` with the title and author found. Series and `key` come from Open Library.
- `searchByTitle`: the first source in `ORDER.search` that answers with something. Empty only if all answered and none had matches; throws if one failed.
- `completeBook`: Open Library by title and author (for key, cover, pages, genre, description, series), Google by title and author (pages, language, description), Apple if the pick didn't come from it. Each match must pass `sameBook`. Never rejects.
- `GET /api/lookup/config` once per session. If it fails, act as `{ google: false, country: 'es' }` and ask again next time.
- Google categories go through `pickGenre`; its language codes map to the names in the form's list.

**Tests:** each field follows `ORDER`; each source failing or timing out alone; all failing throws; none having it gives null; no key means no Google call; an Open Library cover beats Apple's; Apple's fills the gap with its fragment; a different author's same-titled book is ignored.

### Task 5: Screens
**Files:** `client/src/components/{TitleSearch,BookForm,BookPage,Cover}.tsx` with their CSS and tests; `client/scripts/pwa-check.mjs` if it pins the CSP.
- `BookForm.handleSelect`: fill the form from the pick at once, then call `completeBook`. Apply only values that aren't null, only to fields not edited since the pick, and only for the latest pick. Saving before it returns works.
- `TitleSearch`: "Searching…"; failure text "Couldn't search right now. You can enter the details yourself."; when the results come from Apple, a last quiet line "Results from Apple Books".
- `BookPage`: under the cover, "View in Apple Books" when `appleBooksLink(cover_url)` gives a link. New tab, `rel="noopener noreferrer"`, at least 44 px high, styled like the page's other quiet links.
- `Cover.coverAt`: for `*.mzstatic.com`, S/M/L become `200x200bb`, `400x400bb`, `1000x1000bb`, fragment kept.

**Tests:** editing pages or description before the details arrive keeps the edit; a second pick ignores the first's details; the link shows only for an Apple cover; cover sizes.

### Task 6: Checks (Claude)
Full API and client suites, type-check, build, `check:pwa`; a live run over the 37 test ISBNs; a real browser at iPhone size; a fresh review on the strongest model.
