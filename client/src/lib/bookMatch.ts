function words(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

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

/** Any order of names matches, but a shared first name alone doesn't: two Juans aren't one writer. */
export function sharesAuthor(a: string, b: string): boolean {
  const [first, second] = [a, b].map(name => words(name).split(' ').filter(word => /^\p{L}{3,}$/u.test(word)));
  const shared = first.filter(word => second.includes(word));
  return shared.some(word => word !== first[0] || word !== second[0])
    || (shared.length > 0 && Math.min(first.length, second.length) === 1);
}

export function sameBook(a: { title: string; author: string }, b: { title: string; author: string }): boolean {
  const title = normalizeTitle(a.title);
  if (!title || title !== normalizeTitle(b.title)
    || isUnrequestedSupplement(a.title, b.title) || isUnrequestedSupplement(b.title, a.title)) return false;
  return sharesAuthor(a.author, b.author);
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
