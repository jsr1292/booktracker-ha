import { sanitize, safeIsbn, safePages } from './validation.js';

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

type Volume = { volumeInfo?: Record<string, unknown> };
type Found = { book: GoogleBook; isbns: string[] };

function isbn13(isbn: string): string {
  if (isbn.length === 13) return isbn;
  const first12 = `978${isbn.slice(0, 9)}`;
  const sum = [...first12].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return first12 + ((10 - sum % 10) % 10);
}

export function sameIsbn(a: string, b: string): boolean {
  const left = safeIsbn(a);
  const right = safeIsbn(b);
  return !!left && !!right && isbn13(left) === isbn13(right);
}

function identifiers(item: unknown): string[] {
  if (!item || typeof item !== 'object') return [];
  const info = (item as Volume).volumeInfo;
  if (!info || !Array.isArray(info.industryIdentifiers)) return [];
  return info.industryIdentifiers.flatMap(id =>
    id && typeof id === 'object' && typeof id.identifier === 'string' ? [id.identifier] : []);
}

function coverUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:') url.protocol = 'https:';
    return url.protocol === 'https:' ? url.toString() : null;
  } catch { return null; }
}

export function parseVolume(item: unknown): GoogleBook | null {
  if (!item || typeof item !== 'object') return null;
  const info = (item as Volume).volumeInfo;
  if (!info) return null;
  const title = sanitize(info.title);
  const authors = Array.isArray(info.authors) ? info.authors.map(sanitize).filter(Boolean) : [];
  if (!title || !authors.length) return null;
  const images = info.imageLinks && typeof info.imageLinks === 'object' ? info.imageLinks as Record<string, unknown> : {};
  const language = typeof info.language === 'string' && /^[a-z]{2}(-|$)/i.test(info.language) ? info.language.slice(0, 2).toLowerCase() : null;
  return {
    title,
    author: authors.join(', '),
    pages: info.pageCount == null ? null : safePages(info.pageCount),
    description: sanitize(info.description) || null,
    language,
    categories: Array.isArray(info.categories) ? info.categories.map(sanitize).filter(Boolean) : [],
    coverUrl: coverUrl(images.thumbnail ?? images.smallThumbnail),
    isbn: identifiers(item).map(safeIsbn).find(Boolean) ?? null,
  };
}

export function createGoogleBooks(o: { key: string; country: string; fetch?: typeof fetch; baseUrl?: string; now?: () => number }) {
  const request = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const baseUrl = o.baseUrl ?? 'https://www.googleapis.com/books/v1/volumes';
  const cache = new Map<string, { expires: number; found: Found[] }>();

  async function get(query: string, maxResults: number): Promise<Found[]> {
    const cacheKey = `${query}\n${maxResults}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expires > now()) return cached.found;
    cache.delete(cacheKey);
    const url = new URL(baseUrl);
    url.searchParams.set('q', query);
    url.searchParams.set('maxResults', String(maxResults));
    url.searchParams.set('country', o.country);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('Google Books did not answer')); }, 5000);
      });
      const response = await Promise.race([request(url.toString(), { headers: { 'X-goog-api-key': o.key }, signal: controller.signal }), timeout]);
      if (!response.ok) throw new Error(`Google Books answered ${response.status}`);
      const data = await Promise.race([response.json(), timeout]) as { items?: unknown };
      const items = Array.isArray(data?.items) ? data.items : [];
      // Keep only what's used: Google's raw answers are large and this runs on a Raspberry Pi.
      const found = items.flatMap((item): Found[] => {
        const book = parseVolume(item);
        return book ? [{ book, isbns: identifiers(item) }] : [];
      });
      cache.set(cacheKey, { expires: now() + 24 * 60 * 60 * 1000, found });
      if (cache.size > 500) cache.delete(cache.keys().next().value!);
      return found;
    } finally { clearTimeout(timer); }
  }

  return {
    async byIsbn(isbn: string): Promise<GoogleBook | null> {
      const found = await get(`isbn:${isbn}`, 8);
      return found.find(({ isbns }) => isbns.some(other => sameIsbn(isbn, other)))?.book ?? null;
    },
    async search(q: string): Promise<GoogleBook[]> { return (await get(q, 8)).map(({ book }) => book); },
  };
}
