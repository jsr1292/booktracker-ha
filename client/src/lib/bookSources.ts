import type { BookResult, BookSource } from '../api/bookLookup';
import { findApple, searchApple, type AppleBook } from './appleBooks';
import { lookupBne, type BneBook } from './bne';
import { isUnrequestedSupplement, matchesFor, normalizeTitle, sameBook, sharesAuthor } from './bookMatch';
import { getSourceConfig, lookupGoogleIsbn, searchGoogle, withSourceTimeout } from './googleBooks';
import * as ol from './openLibrary';
import type { ImageCheck } from './coverImage';

export const ORDER = {
  scan: ['google', 'openLibrary', 'bne'],
  pages: ['google', 'openLibrary', 'bne'],
  language: ['google', 'openLibrary', 'bne'],
  cover: ['openLibrary', 'apple', 'google'],
  description: ['apple', 'google', 'openLibrary'],
  genre: ['apple', 'openLibrary', 'google'],
  search: ['apple', 'google', 'openLibrary'],
} as const satisfies Record<string, readonly BookSource[]>;

type Candidates = Partial<Record<BookSource, BookResult | null>>;
type Answer<T> = { answered: true; value: T } | { answered: false; value: null };

// One scan takes Open Library 3 to 5 seconds (three requests), so the usual limit would cut it off.
const OPEN_LIBRARY_MS = 10_000;

export type CoverAnswer = { url: string } | 'none' | 'unanswered';

export async function findCover(
  book: { title: string; author?: string | null; isbn?: string | null; cover_url?: string | null },
  options: { check: (url: string) => Promise<ImageCheck>; beforeApple?: () => Promise<void> },
): Promise<CoverAnswer> {
  const config = await getSourceConfig();
  const author = book.author?.trim() || null;
  const identity = { title: book.title, author: author ?? '' };
  const seen = new Set([book.cover_url].filter((url): url is string => !!url));
  let unanswered = false;
  const tryCover = async (url: string | null | undefined, source: BookSource): Promise<CoverAnswer | null> => {
    if (!url || seen.has(url)) return null;
    if (source === 'openLibrary' && !/^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[SML]\.jpg(?:[?#]|$)/i.test(url)) return null;
    seen.add(url);
    let result: ImageCheck;
    try { result = await options.check(url); } catch { result = 'unknown'; }
    if (result === 'unknown') unanswered = true;
    return result === 'ok' ? { url } : null;
  };
  for (const source of ORDER.cover) {
    if (source === 'google' && !config.google) continue;
    if (source === 'apple') {
      if (!author) continue;
      try { await options.beforeApple?.(); } catch { unanswered = true; continue; }
    }
    if (source === 'openLibrary') {
      if (book.isbn) {
        const edition = await ask(() => ol.lookupIsbn(book.isbn!), OPEN_LIBRARY_MS);
        if (!edition.answered) unanswered = true;
        const matched = sameEdition(edition.value ? { ...edition.value, source, key: edition.value.workKey, isbn: book.isbn!, series: null, seriesIndex: null } : null, identity as BookResult);
        const found = await tryCover(matched?.coverUrl, source);
        if (found) return found;
      }
      if (author) {
        const works = await ask(() => ol.findOpenLibraryWorks(book.title, author), OPEN_LIBRARY_MS);
        if (!works.answered) unanswered = true;
        for (const hit of matchesFor(identity, works.value ?? [])) {
          const found = await tryCover(hit.coverUrl, source);
          if (found) return found;
        }
      }
    } else if (source === 'apple') {
      const apple = await ask(() => findApple(book.title, author!, config.country));
      if (!apple.answered) unanswered = true;
      const found = await tryCover(apple.value?.coverUrl, source);
      if (found) return found;
    } else if (source === 'google') {
      if (book.isbn) {
        const edition = await ask(() => lookupGoogleIsbn(book.isbn!));
        if (!edition.answered) unanswered = true;
        const found = await tryCover(sameEdition(edition.value, identity as BookResult)?.coverUrl, source);
        if (found) return found;
      }
      if (author) {
        const books = await ask(() => searchGoogle(`${book.title} ${author}`));
        if (!books.answered) unanswered = true;
        for (const hit of matchesFor(identity, books.value ?? [])) {
          const found = await tryCover(hit.coverUrl, source);
          if (found) return found;
        }
      }
    }
  }
  return unanswered ? 'unanswered' : 'none';
}

async function ask<T>(request: () => Promise<T>, ms?: number): Promise<Answer<T>> {
  try { return { answered: true, value: await withSourceTimeout(request, ms) }; }
  catch { return { answered: false, value: null }; }
}

function fromApple(book: AppleBook): BookResult {
  return { ...book, source: 'apple', pages: null, language: null, isbn: null, key: null };
}

function fromBne(book: BneBook): BookResult {
  return { ...book, source: 'bne', description: null, genre: null, coverUrl: null, isbn: null, key: null };
}

function fromOl(book: ol.OLSearchResult): BookResult {
  return { source: 'openLibrary', title: book.title, author: book.author, key: book.key || null,
    pages: book.pages, language: book.language, description: book.description, genre: book.genre,
    coverUrl: book.coverUrl, isbn: null };
}

function matching(book: BookResult | null | undefined, identity: BookResult): BookResult | null {
  return book && sameBook(identity, book) ? book : null;
}

/** For records found by the printed ISBN: only a different title and a different author rule one out. */
function sameEdition(book: BookResult | null | undefined, identity: BookResult): BookResult | null {
  if (!book) return null;
  return normalizeTitle(book.title) === normalizeTitle(identity.title) || sharesAuthor(book.author, identity.author) ? book : null;
}

const hasAuthor = (book: BookResult | null | undefined): boolean => !!book?.author && book.author !== 'Unknown';

function choose<K extends keyof BookResult>(candidates: Candidates, order: readonly BookSource[], field: K): BookResult[K] | null {
  for (const source of order) {
    const value = candidates[source]?.[field];
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

function merge(identity: BookResult, candidates: Candidates): BookResult {
  const book: BookResult = { ...identity,
    pages: choose(candidates, ORDER.pages, 'pages') ?? identity.pages,
    language: choose(candidates, ORDER.language, 'language') ?? identity.language,
    coverUrl: choose(candidates, ORDER.cover, 'coverUrl') ?? identity.coverUrl,
    description: choose(candidates, ORDER.description, 'description') ?? identity.description,
    genre: choose(candidates, ORDER.genre, 'genre') ?? identity.genre,
  };
  const openLibrary = candidates.openLibrary;
  if (openLibrary) {
    book.key = openLibrary.key || identity.key;
    book.series = openLibrary.series ?? identity.series ?? null;
    book.seriesIndex = openLibrary.seriesIndex ?? identity.seriesIndex ?? null;
  }
  return book;
}

export async function lookupByIsbn(isbn: string): Promise<BookResult | null> {
  const normalized = isbn.replace(/[\s-]/g, '').toUpperCase();
  const config = await getSourceConfig();
  const [google, openLibrary] = await Promise.all([
    config.google ? ask(() => lookupGoogleIsbn(normalized)) : Promise.resolve({ answered: false, value: null } as const),
    ask(async () => {
      const book = await ol.lookupIsbn(normalized);
      return book ? { ...book, source: 'openLibrary' as const, key: book.workKey, isbn: normalized } : null;
    }, OPEN_LIBRARY_MS),
  ]);
  const candidates: Candidates = { google: google.value, openLibrary: openLibrary.value };
  let identity: BookResult | null | undefined = ORDER.scan.map(source => candidates[source]).find(book => book != null);
  if (identity) candidates.openLibrary = sameEdition(candidates.openLibrary, identity);
  let bneAnswered = false;
  const authorKnown = () => ORDER.scan.some(source => hasAuthor(candidates[source]));
  if (!identity || !authorKnown() || choose(candidates, ORDER.pages, 'pages') === null) {
    const bne = await ask(() => lookupBne(normalized));
    bneAnswered = bne.answered;
    const book = bne.value ? fromBne(bne.value) : null;
    candidates.bne = identity ? sameEdition(book, identity) : book;
    identity ??= candidates.bne;
  }
  if (!identity) {
    // A source that didn't answer might have it, so that isn't "not found".
    if ((config.google && !google.answered) || !openLibrary.answered || !bneAnswered) throw new Error('Could not look up this book right now');
    return null;
  }
  const author = ORDER.scan.map(source => candidates[source]).find(hasAuthor)?.author;
  const found: BookResult = { ...identity, author: author ?? '', isbn: normalized, series: null, seriesIndex: null };
  if (author) {
    const apple = await ask(() => findApple(found.title, author, config.country));
    candidates.apple = matching(apple.value ? fromApple(apple.value) : null, found);
  }
  return merge(found, candidates);
}

export async function searchByTitle(query: string): Promise<BookResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];
  const config = await getSourceConfig();
  const searches = {
    apple: async () => (await searchApple(trimmed, config.country, 8)).map(fromApple),
    google: () => searchGoogle(trimmed),
    openLibrary: async () => (await ol.searchOpenLibrary(trimmed, 6, 'q')).map(fromOl),
  };
  let failed = false;
  for (const source of ORDER.search) {
    if (source === 'google' && !config.google) continue;
    const result = await ask(searches[source], source === 'openLibrary' ? OPEN_LIBRARY_MS : undefined);
    failed ||= !result.answered;
    const books = result.value?.filter(book => !isUnrequestedSupplement(book.title, trimmed)) ?? [];
    if (books.length) return books.slice(0, 6);
  }
  if (failed) throw new Error('Could not search for books right now');
  return [];
}

export async function completeBook(picked: BookResult): Promise<BookResult> {
  try {
    const config = await getSourceConfig();
    const query = `${picked.title} ${picked.author}`;
    const [openLibrary, google, apple] = await Promise.all([
      ask(async () => {
        // Open Library often splits one book over several records, each with its own gaps.
        const hits = matchesFor(picked, await ol.findOpenLibraryWorks(picked.title, picked.author));
        if (!hits.length) return null;
        const hit = { ...hits[0], pages: hits.find(book => book.pages)?.pages ?? null,
          coverUrl: hits.find(book => book.coverUrl)?.coverUrl ?? null };
        const details = hit.key ? await ol.fetchWorkDetails(hit.key).catch(() => null) : null;
        return { ...fromOl(hit), description: details?.description ?? hit.description, genre: details?.genre ?? hit.genre,
          series: details?.series ?? null, seriesIndex: details?.seriesIndex ?? null };
      }, OPEN_LIBRARY_MS),
      config.google ? ask(async () => matchesFor(picked, await searchGoogle(query))[0] ?? null)
        : Promise.resolve({ answered: false, value: null } as const),
      picked.source !== 'apple' ? ask(async () => {
        const book = await findApple(picked.title, picked.author, config.country);
        return matching(book ? fromApple(book) : null, picked);
      }) : Promise.resolve({ answered: true, value: picked } as const),
    ]);
    const candidates: Candidates = { openLibrary: openLibrary.value, google: google.value, apple: apple.value };
    const source = picked.source ?? 'openLibrary';
    // Keep the original provider's populated values, filling its gaps with fresh details.
    const populated = Object.fromEntries(Object.entries(picked).filter(([, value]) => value != null && value !== ''));
    candidates[source] = { ...picked, ...candidates[source], ...populated };
    return merge(picked, candidates);
  } catch { return { ...picked }; }
}
