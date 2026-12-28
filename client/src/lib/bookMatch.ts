function words(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function fullTitle(s: string): string {
  return words(s.replace(/\s*\([^)]*\)\s*$/, ''));
}

/** The title without its subtitle or series label. */
export function normalizeTitle(s: string): string {
  return words(s.replace(/\s*\([^)]*\)\s*$/, '').replace(/:.*$/, ''));
}

// Inspect the original title before removing subtitles: those often say "summary".
const SUPPLEMENTS = [
  /\bpacks?\b/, /\b(summary|summaries|resumen|resumenes)\b/,
  /\b(analysis|analyses|analisis)\b/, /\b(study guides?|guias? de estudio|guias? de lectura)\b/,
  /\b(box(?:ed)? sets?|estuches?|[0-9]+ book set)\b/,
  /\b(graphic novels?|novelas? graficas?)\b/,
];

export function isUnrequestedSupplement(title: string, query: string): boolean {
  return SUPPLEMENTS.some(pattern => pattern.test(words(title)) && !pattern.test(words(query)));
}

/** Two names in common, in any order, or the only one there is: two Juans or two Herberts aren't one writer. */
export function sharesAuthor(a: string, b: string): boolean {
  const [first, second] = [a, b].map(name => words(name).split(' ').filter(word => /^\p{L}{3,}$/u.test(word)));
  const shared = new Set(first.filter(word => second.includes(word)));
  return shared.size > 1 || (shared.size === 1 && Math.min(first.length, second.length) === 1);
}

/** The number in a tail such as "(Volume 2)"; years are not volumes. */
function volume(title: string): string | undefined {
  return title.match(/\(([^)]*)\)\s*$/)?.[1].match(/\b\d{1,3}\b/)?.[0];
}

export function sameBook(a: { title: string; author: string }, b: { title: string; author: string }): boolean {
  const title = normalizeTitle(a.title);
  if (!title || title !== normalizeTitle(b.title)
    || isUnrequestedSupplement(a.title, b.title) || isUnrequestedSupplement(b.title, a.title)) return false;
  // A source may leave the subtitle out, but two different ones are two books of a series ("Star Wars: ...").
  const [first, second] = [fullTitle(a.title), fullTitle(b.title)];
  if (first !== second && first !== title && second !== title) return false;
  const [one, other] = [volume(a.title), volume(b.title)];
  if (one && other && Number(one) !== Number(other)) return false;
  return sharesAuthor(a.author, b.author);
}

/** The books that are `wanted`: those with its exact title, or else the one title that only differs by a subtitle. */
export function matchesFor<T extends { title: string; author: string }>(wanted: { title: string; author: string }, books: T[]): T[] {
  const same = books.filter(book => sameBook(wanted, book));
  const exact = same.filter(book => fullTitle(book.title) === fullTitle(wanted.title));
  if (exact.length) return exact;
  // Several subtitles are a series, and nothing says which of its books this is.
  return new Set(same.map(book => fullTitle(book.title))).size > 1 ? [] : same;
}

/** Compare the two printed ISBN forms; an ISBN-10 always maps to a 978 prefix. */
export function sameIsbn(a: string, b: string): boolean {
  const canonical = (value: string): string | null => {
    const isbn = value.replace(/[\s-]/g, '').toUpperCase();
    if (/^\d{13}$/.test(isbn)) return isbn;
    if (!/^\d{9}[\dX]$/.test(isbn)) return null;
    const base = `978${isbn.slice(0, 9)}`;
    const sum = [...base].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
    return base + ((10 - sum % 10) % 10);
  };
  const first = canonical(a);
  return first !== null && first === canonical(b);
}
