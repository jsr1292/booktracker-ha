import { withSourceTimeout } from './googleBooks';

export function coverAt(url: string, size: 'S'|'M'|'L'): string {
  try {
    const host = new URL(url).hostname;
    if (host === 'covers.openlibrary.org') return url.replace(/-[SML](\.jpg)(?=[?#]|$)/i, `-${size}$1`);
    if (host === 'mzstatic.com' || host.endsWith('.mzstatic.com')) {
      const dimension = { S: '200x200bb', M: '400x400bb', L: '1000x1000bb' }[size];
      return url.replace(/\d+x\d+bb(?=\.[a-z]+(?:[?#]|$))/i, dimension);
    }
    return url;
  } catch { return url; }
}

/**
 * Where Google has no cover it sends a grey "image not available": 128x170 at zoom 1, 57x80 at zoom 5.
 * Real covers can have the first size, but then not the second. Null when this image can't be that picture.
 */
export function otherGoogleSize(url: string, width: number, height: number): { url: string; blank: string } | null {
  if (!url.startsWith('https://books.google.com/')) return null;
  const size = `${width}x${height}`;
  if (size !== '128x170' && size !== '57x80') return null;
  const [zoom, blank] = size === '128x170' ? ['5', '57x80'] : ['1', '128x170'];
  const other = new URL(url);
  other.searchParams.set('zoom', zoom);
  return { url: other.href, blank };
}

/** Open Library's images sit on many archive.org machines, and one can be down. Only its own answer tells that from a cover it doesn't have. */
async function openLibraryHasNone(url: string): Promise<boolean> {
  const cover = new URL(url);
  cover.searchParams.set('default', 'false');
  try { return (await withSourceTimeout(signal => fetch(cover.href, { redirect: 'manual', signal }))).status === 404; }
  catch { return false; }
}

type Loaded = { width: number; height: number } | 'failed' | 'slow';

function load(url: string, ms: number): Promise<Loaded> {
  return new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => finish('slow'), ms);
    const finish = (result: Loaded) => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      resolve(result);
    };
    img.onload = () => finish({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => finish('failed');
    img.src = url;
  });
}

export type ImageCheck = 'ok' | 'broken' | 'unknown';

/** Unknown is anything that says more about the connection or the site than about the cover. */
export async function checkImage(url: string, ms = 15000): Promise<ImageCheck> {
  const shown = coverAt(url, 'M');
  const image = await load(shown, ms);
  if (image === 'slow' || (image === 'failed' && !navigator.onLine)) return 'unknown';
  if (image === 'failed') return !shown.startsWith('https://covers.openlibrary.org/') || await openLibraryHasNone(shown) ? 'broken' : 'unknown';
  if (image.width <= 1) return 'broken';
  const other = otherGoogleSize(shown, image.width, image.height);
  if (!other) return 'ok';
  const second = await load(other.url, ms);
  if (typeof second === 'string') return 'unknown';
  return `${second.width}x${second.height}` === other.blank ? 'broken' : 'ok';
}
