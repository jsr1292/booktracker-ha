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

/** Without a cover, Open Library can send a single pixel and Google a grey "image not available" in these two sizes. */
export function isRealCover(url: string, width: number, height: number): boolean {
  if (width <= 1) return false;
  return !(url.startsWith('https://books.google.com/') && ['128x170', '57x80'].includes(`${width}x${height}`));
}

export type ImageCheck = 'ok' | 'broken' | 'unknown';

export function checkImage(url: string, ms = 15000): Promise<ImageCheck> {
  return new Promise(resolve => {
    const img = new Image();
    let done = false;
    const finish = (result: ImageCheck) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish('unknown'), ms);
    img.onload = () => finish(isRealCover(url, img.naturalWidth, img.naturalHeight) ? 'ok' : 'broken');
    img.onerror = () => finish(navigator.onLine === false ? 'unknown' : 'broken');
    img.src = coverAt(url, 'M');
  });
}
