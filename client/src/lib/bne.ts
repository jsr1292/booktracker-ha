import { sameIsbn } from './bookMatch';
import { MARC_LANG } from './openLibrary';

export interface BneBook {
  title: string;
  author: string;
  pages: number | null;
  language: string | null;
}

function parseBook(xml: string, isbn: string): BneBook | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagNameNS('*', 'parsererror').length || doc.getElementsByTagNameNS('*', 'diagnostic').length) {
    throw new Error('BNE returned an invalid answer');
  }
  for (const record of Array.from(doc.getElementsByTagNameNS('*', 'record'))) {
    // SRU also has a record element; only inspect direct MARC fields.
    const fields = (tag: string, code: string): string[] => Array.from(record.children)
      .filter(node => node.localName === 'datafield' && node.getAttribute('tag') === tag)
      .flatMap(node => Array.from(node.children).filter(sub => sub.localName === 'subfield' && sub.getAttribute('code') === code)
        .map(sub => sub.textContent?.trim() ?? ''));
    const matches = fields('020', 'a').some(value => {
      const printed = value.match(/^[\dXx][\dXx\s-]*/)?.[0] ?? '';
      return sameIsbn(printed, isbn);
    });
    if (!matches) continue;
    const title = fields('245', 'a')[0]?.replace(/[\s:/.]+$/, '').trim();
    if (!title) continue;
    const author = fields('100', 'a')[0] ?? '';
    const parts = author.split(',').map(part => part.trim());
    const pageMatch = fields('300', 'a')[0]?.match(/\b(\d+)\s*(?:p\.|páginas\b|paginas\b)/i);
    const languageCode = Array.from(record.children).find(node => node.localName === 'controlfield' && node.getAttribute('tag') === '008')
      ?.textContent?.slice(35, 38).toLowerCase();
    return { title, author: parts.length > 1 ? `${parts[1]} ${parts[0]}`.trim() : author,
      pages: pageMatch && Number(pageMatch[1]) > 0 ? Number(pageMatch[1]) : null,
      language: languageCode ? MARC_LANG[languageCode] ?? null : null };
  }
  return null;
}

export async function lookupBne(isbn: string): Promise<BneBook | null> {
  const normalized = isbn.replace(/[\s-]/g, '').toUpperCase();
  const url = new URL('https://catalogo.bne.es/view/sru/34BNE_INST');
  url.search = new URLSearchParams({ version: '1.2', operation: 'searchRetrieve', recordSchema: 'marcxml',
    maximumRecords: '5', query: `alma.isbn=${normalized}` }).toString();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error('BNE timeout')); controller.abort(); }, 5000);
  });
  try {
    return await Promise.race([deadline, (async () => {
      const response = await fetch(url.href, { signal: controller.signal });
      if (!response.ok) throw new Error('BNE did not answer');
      return parseBook(await response.text(), normalized);
    })()]);
  } finally { clearTimeout(timer!); }
}
