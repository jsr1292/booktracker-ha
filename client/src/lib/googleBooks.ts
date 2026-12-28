import type { BookResult } from '../api/bookLookup';
import { fetchGoogleIsbn, fetchGoogleSearch, fetchLookupConfig } from './auth';
import { pickGenre } from './openLibrary';

/** Wire format shared with the Google proxy; no API key is ever sent here. */
export interface GoogleBook {
  title: string;
  author: string;
  pages: number | null;
  description: string | null;
  language: string | null;
  categories: string[];
  coverUrl: string | null;
  isbn: string | null;
}

export interface LookupConfig { google: boolean; country: string }

/** The budget includes response bodies and multi-request source lookups. */
export async function withSourceTimeout<T>(request: (signal: AbortSignal) => Promise<T>, ms = 5000): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error('Book source timeout')); controller.abort(); }, ms);
  });
  try { return await Promise.race([deadline, request(controller.signal)]); }
  finally { clearTimeout(timer!); }
}

let config: LookupConfig | null = null;
let pendingConfig: Promise<LookupConfig> | null = null;

export async function getSourceConfig(): Promise<LookupConfig> {
  if (config) return config;
  if (pendingConfig) return pendingConfig;
  pendingConfig = withSourceTimeout(fetchLookupConfig)
    .then(value => {
      if (typeof value?.google !== 'boolean' || !/^[a-z]{2}$/.test(value.country)) throw new Error('Invalid lookup config');
      config = { google: value.google, country: value.country };
      return config;
    })
    .catch(() => ({ google: false, country: 'es' }))
    .finally(() => { pendingConfig = null; });
  return pendingConfig;
}

const LANGUAGES: Record<string, string> = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese',
  nl: 'Dutch', sv: 'Swedish', no: 'Norwegian', nb: 'Norwegian', nn: 'Norwegian',
  da: 'Danish', fi: 'Finnish', pl: 'Polish', ru: 'Russian', ja: 'Japanese', zh: 'Chinese',
  ko: 'Korean', ar: 'Arabic', hi: 'Hindi', ca: 'Catalan', eu: 'Basque', gl: 'Galician',
};

function fromGoogle(book: GoogleBook): BookResult {
  return { source: 'google', key: null, title: book.title, author: book.author,
    pages: book.pages, description: book.description, genre: pickGenre(book.categories),
    language: book.language ? LANGUAGES[book.language.toLowerCase()] ?? 'Other' : null,
    coverUrl: book.coverUrl, isbn: book.isbn, series: null, seriesIndex: null };
}

export async function lookupGoogleIsbn(isbn: string): Promise<BookResult | null> {
  const { book } = await withSourceTimeout(signal => fetchGoogleIsbn(isbn, signal));
  return book ? fromGoogle(book) : null;
}

export async function searchGoogle(query: string): Promise<BookResult[]> {
  const { books } = await withSourceTimeout(signal => fetchGoogleSearch(query, signal));
  return books.map(fromGoogle);
}
