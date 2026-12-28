import { isUnrequestedSupplement, sameBook } from './bookMatch';

export interface AppleBook {
  title: string;
  author: string;
  description: string | null;
  genre: string | null;
  coverUrl: string | null;
}

const GENRES = new Map([
  ['10063', 'Science Fiction'], ['10044', 'Fantasy'], ['11002', 'Fantasy'], ['11004', 'Fantasy'],
  ['10048', 'Horror'], ['9032', 'Mystery'], ['9003', 'Romance'], ['9008', 'Biography'],
  ['9015', 'History'], ['10080', 'History'], ['10091', 'Philosophy'], ['10093', 'Poetry'],
  ['9019', 'Science'], ['9025', 'Self-Help'], ['10119', 'Self-Help'], ['9031', 'Fiction'],
  ['10042', 'Fiction'], ['10049', 'Fiction'],
]);
const NARROWER = ['Horror', 'Fantasy', 'Science Fiction'];

/** Apple lists the best fit first; only its broadest shelves give way to a narrower one further down. */
export function appleGenre(ids: string[]): string | null {
  const genres = ids.flatMap(id => GENRES.get(id) ?? []);
  const broad = genres[0] === 'Mystery' || genres[0] === 'Fiction';
  return (broad && genres.find(genre => NARROWER.includes(genre))) || genres[0] || null;
}

export function appleBooksLink(coverUrl: string | null | undefined): string | null {
  if (!coverUrl) return null;
  try {
    const url = new URL(coverUrl);
    const match = url.hash.match(/^#apple=([a-z]{2})\/([1-9]\d*)$/);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.mzstatic.com') || !match) return null;
    return `https://books.apple.com/${match[1]}/book/id${match[2]}`;
  } catch { return null; }
}

function htmlText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const doc = new DOMParser().parseFromString(value.replace(/<br\s*\/?\s*>/gi, '\n'), 'text/html');
  doc.querySelectorAll('script, style').forEach(node => node.remove());
  return doc.body.textContent?.trim() || null;
}

function parseBook(value: unknown, query: string, country: string): AppleBook | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const title = htmlText(item.trackName);
  const author = htmlText(item.artistName);
  if (!title || !author || isUnrequestedSupplement(title, query)) return null;
  let coverUrl: string | null = null;
  if (typeof item.artworkUrl100 === 'string' && /^[1-9]\d*$/.test(String(item.trackId))) {
    try {
      const url = new URL(item.artworkUrl100);
      url.pathname = url.pathname.replace('100x100bb', '600x600bb');
      url.hash = `apple=${country}/${item.trackId}`;
      if (appleBooksLink(url.href)) coverUrl = url.href;
    } catch { /* Missing or invalid artwork is not a failed book lookup. */ }
  }
  return {
    // Drop series labels, but keep a requested adaptation's identity as a subtitle.
    title: title.replace(/\s*\(([^)]*)\)\s*$/, (_, tail: string) =>
      isUnrequestedSupplement(tail, '') ? `: ${tail.trim()}` : '').trim(), author,
    description: htmlText(item.description),
    genre: appleGenre(Array.isArray(item.genreIds) ? item.genreIds.map(String) : []), coverUrl,
  };
}

const cache = new Map<string, AppleBook[]>();
let blockedUntil = 0;

export async function searchApple(query: string, country: string, limit = 8): Promise<AppleBook[]> {
  const url = new URL('https://itunes.apple.com/search');
  url.search = new URLSearchParams({ term: query, country, media: 'ebook', entity: 'ebook', limit: String(limit) }).toString();
  const key = url.href;
  const cached = cache.get(key);
  if (cached) return cached.map(book => ({ ...book }));
  if (Date.now() < blockedUntil) throw new Error('Apple Books is temporarily unavailable');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error('Apple Books timeout')); controller.abort(); }, 5000);
  });
  try {
    const books = await Promise.race([deadline, (async () => {
      const response = await fetch(url.href, { signal: controller.signal });
      if (response.status === 403 || response.status === 429) blockedUntil = Date.now() + 60_000;
      if (!response.ok) throw new Error('Apple Books did not answer');
      const data = await response.json();
      if (!Array.isArray(data?.results)) throw new Error('Apple Books returned an invalid answer');
      return data.results.map((item: unknown) => parseBook(item, query, country))
        .filter((book: AppleBook | null): book is AppleBook => book !== null) as AppleBook[];
    })()]);
    cache.set(key, books);
    return books.map(book => ({ ...book }));
  } finally { clearTimeout(timer!); }
}

export async function findApple(title: string, author: string, country: string): Promise<AppleBook | null> {
  return (await searchApple(`${title} ${author}`, country)).find(book => sameBook({ title, author }, book)) ?? null;
}
