import { useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from '../types';
import { readsOf } from '../lib/bookFields';

type Format = 'paper' | 'ebook' | 'audio';

export interface YearRead {
  book: Book;
  date_started: string | null;
  date_finished: string;
  rating: number | null;
  isReread: boolean;
  pages: number | null;
  days: number | null;
}

export interface YearReview {
  year: number;
  reads: YearRead[];
  readsCount: number;
  pages: number;
  months: number[];
  topRated: YearRead[];
  longest: YearRead | null;
  shortest: YearRead | null;
  fastest: YearRead | null;
  favouriteGenre: { name: string; count: number } | null;
  favouriteAuthor: { name: string; count: number } | null;
  formats: { format: Format; count: number }[];
  rereads: number;
  first: YearRead | null;
  last: YearRead | null;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

function allReads(books: Book[]): YearRead[] {
  return books.flatMap(book => readsOf(book).map(r => ({
    book,
    date_started: r.date_started,
    date_finished: r.date_finished,
    rating: r.rating,
    isReread: r.isReread,
    pages: book.pages && book.pages > 0 ? book.pages : null,
    days: r.date_started ? daysBetween(r.date_started, r.date_finished) : null,
  })));
}

/** Years (newest first) in which at least one read was finished. */
export function yearsWithReads(books: Book[]): number[] {
  const years = new Set<number>();
  for (const r of allReads(books)) years.add(Number(r.date_finished.slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

function favourite(values: (string | null | undefined)[]): { name: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const v of values) {
    const name = v?.trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  let best: { name: string; count: number } | null = null;
  for (const [name, count] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!best || count > best.count) best = { name, count };
  }
  return best;
}

export function computeYearReview(books: Book[], year: number): YearReview {
  const reads = allReads(books)
    .filter(r => r.date_finished.startsWith(`${year}-`))
    .sort((a, b) => a.date_finished.localeCompare(b.date_finished) || a.book.title.localeCompare(b.book.title));
  const months = Array<number>(12).fill(0);
  for (const r of reads) months[Number(r.date_finished.slice(5, 7)) - 1]++;
  const withPages = reads.filter(r => r.pages);
  const withDays = reads.filter(r => r.days !== null && r.days >= 0);
  const formats = (['paper', 'ebook', 'audio'] as Format[])
    .map(format => ({ format, count: reads.filter(r => r.book.format === format).length }))
    .filter(f => f.count > 0);
  return {
    year,
    reads,
    readsCount: reads.length,
    pages: reads.reduce((s, r) => s + (r.pages ?? 0), 0),
    months,
    topRated: reads.filter(r => r.rating)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.date_finished.localeCompare(b.date_finished))
      .slice(0, 3),
    longest: withPages.reduce<YearRead | null>((m, r) => (!m || r.pages! > m.pages! ? r : m), null),
    shortest: withPages.reduce<YearRead | null>((m, r) => (!m || r.pages! < m.pages! ? r : m), null),
    fastest: withDays.reduce<YearRead | null>((m, r) => (!m || r.days! < m.days! ? r : m), null),
    favouriteGenre: favourite(reads.map(r => r.book.genre)),
    favouriteAuthor: favourite(reads.map(r => r.book.author)),
    formats,
    rereads: reads.filter(r => r.isReread).length,
    first: reads[0] ?? null,
    last: reads[reads.length - 1] ?? null,
  };
}

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FORMAT_LABEL: Record<Format, string> = { paper: 'Paper', ebook: 'E-book', audio: 'Audio' };

function Cover({ book, size = 56 }: { book: Book; size?: number }) {
  const [failed, setFailed] = useState(false);
  const h = Math.round(size * 1.5);
  const box = { width: size, height: h, borderRadius: 'var(--r-xs)', flexShrink: 0 } as const;
  if (book.cover_url && !failed) {
    return <img src={book.cover_url} alt="" loading="lazy" onError={() => setFailed(true)} style={{ ...box, objectFit: 'cover', background: 'var(--fill-1)' }} />;
  }
  return (
    <div aria-hidden="true" style={{ ...box, background: 'var(--fill-2)', border: '1px solid var(--glass-stroke)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 4, boxSizing: 'border-box', overflow: 'hidden', fontSize: 10, lineHeight: 1.2, textAlign: 'center', color: 'var(--text2)', fontFamily: 'var(--font-display)' }}>
      {book.title}
    </div>
  );
}

function Stat({ label, value, sub, index }: { label: string; value: string; sub?: string; index: number }) {
  return (
    <div className="glass-card yir-in" style={{ ['--i' as string]: index, minWidth: 0 }}>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere', lineHeight: 1.25 }}>{value}</div>
      {sub && <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4, overflowWrap: 'anywhere' }}>{sub}</div>}
    </div>
  );
}

function Highlight({ label, r }: { label: string; r: YearRead }) {
  return (
    <div className="glass-card" style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
      <Cover book={r.book} size={36} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12, color: 'var(--text3)' }}>{label}</div>
        <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{r.book.title}</div>
        <div style={{ fontSize: 13, color: 'var(--text2)' }}>{r.date_finished}</div>
      </div>
    </div>
  );
}

interface Props {
  books: Book[];
  initialYear?: number;
  onClose: () => void;
}

export default function YearInReview({ books, initialYear, onClose }: Props) {
  const backButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backButton.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  const years = useMemo(() => yearsWithReads(books), [books]);
  const [picked, setPicked] = useState<number | null>(initialYear ?? null);
  const year = picked ?? years[0] ?? initialYear ?? new Date().getFullYear();
  const review = useMemo(() => computeYearReview(books, year), [books, year]);
  const maxMonth = Math.max(1, ...review.months);
  const pickerYears = years.length ? years : [year];
  let n = 0;

  return (
    <div role="dialog" aria-modal="true" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }} aria-label={`${year} in books`} style={{ position: 'fixed', inset: 0, zIndex: 300, overflowY: 'auto', background: 'var(--bg)', fontFamily: 'var(--font-ui)', color: 'var(--text)' }}>
      <style>{`
        .yir-in { animation: yir-rise 0.6s var(--ease-out) both; animation-delay: calc(var(--i, 0) * 70ms); }
        @keyframes yir-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: reduce) { .yir-in { animation: none; } }
      `}</style>
      <div aria-hidden="true" style={{ position: 'fixed', inset: 0, background: 'var(--ambient)', pointerEvents: 'none' }} />
      <div style={{ position: 'relative', maxWidth: 760, margin: '0 auto', padding: 'max(env(safe-area-inset-top, 0px), 12px) 16px calc(var(--above-nav) + 72px)', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <button ref={backButton} type="button" className="btn-ghost" onClick={onClose} style={{ minHeight: 44, minWidth: 44 }}>← Back</button>
          {pickerYears.length > 1 && (
            <div className="segmented" role="group" aria-label="Year" style={{ overflowX: 'auto', maxWidth: '70%' }}>
              {pickerYears.map(y => (
                <button key={y} type="button" className={`segmented-item${y === year ? ' active' : ''}`} aria-pressed={y === year} onClick={() => setPicked(y)} style={{ minHeight: 44, minWidth: 56 }}>{y}</button>
              ))}
            </div>
          )}
        </div>

        {review.readsCount === 0 ? (
          <div className="glass-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 28, color: 'var(--gold)', marginBottom: 8 }}>{year}</div>
            <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 6 }}>No finished books yet</div>
            <div style={{ fontSize: 14, color: 'var(--text2)' }}>Finish a book and your year in books will start to take shape here.</div>
          </div>
        ) : (
          <>
            <div className="yir-in" style={{ ['--i' as string]: n++, textAlign: 'center', padding: '24px 0 8px' }}>
              <div style={{ fontSize: 14, color: 'var(--text2)' }}>Your {year} in books</div>
              <div data-testid="yir-reads" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(72px, 24vw, 128px)', fontWeight: 700, color: 'var(--gold)', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>{review.readsCount}</div>
              <div style={{ fontSize: 17, color: 'var(--text)' }}>{review.readsCount === 1 ? 'book read' : 'books read'}</div>
              {review.pages > 0 && (
                <div style={{ marginTop: 18 }}>
                  <div data-testid="yir-pages" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(32px, 10vw, 48px)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{review.pages.toLocaleString()}</div>
                  <div style={{ fontSize: 14, color: 'var(--text2)' }}>pages turned</div>
                </div>
              )}
            </div>

            <section className="yir-in" style={{ ['--i' as string]: n++ }}>
              <div className="section-title">Month by month</div>
              <div className="glass-card" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 150, padding: '16px 14px 10px' }}>
                {review.months.map((c, i) => (
                  <div key={i} role="img" aria-label={`${MONTH_NAMES[i]}: ${c} ${c === 1 ? 'read' : 'reads'}`} style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontSize: 11, color: 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{c > 0 ? c : ''}</span>
                    <div style={{ width: '100%', maxWidth: 22, height: c > 0 ? `${Math.max(8, (c / maxMonth) * 80)}%` : 3, borderRadius: 'var(--r-xs)', background: c > 0 ? 'linear-gradient(180deg, var(--gold-light), var(--gold))' : 'var(--fill-2)' }} />
                    <span style={{ fontSize: 11, color: 'var(--text2)' }}>{MONTHS[i]}</span>
                  </div>
                ))}
              </div>
            </section>

            {review.topRated.length > 0 && (
              <section className="yir-in" style={{ ['--i' as string]: n++ }}>
                <div className="section-title">Top rated</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {review.topRated.map((r, i) => (
                    <div key={`${r.book.id}-${r.date_finished}-${i}`} className="glass-card" style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0 }}>
                      <Cover book={r.book} size={40} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{r.book.title}</div>
                        {r.book.author && <div style={{ fontSize: 13, color: 'var(--text2)', overflowWrap: 'anywhere' }}>{r.book.author}</div>}
                      </div>
                      <div style={{ color: 'var(--gold)', fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap' }} aria-label={`${r.rating} out of 5`}>★ {r.rating}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              {review.longest && <Stat index={n++} label="Longest book" value={review.longest.book.title} sub={`${review.longest.pages!.toLocaleString()} pages`} />}
              {review.shortest && review.shortest !== review.longest && <Stat index={n++} label="Shortest book" value={review.shortest.book.title} sub={`${review.shortest.pages!.toLocaleString()} pages`} />}
              {review.fastest && <Stat index={n++} label="Fastest read" value={review.fastest.book.title} sub={review.fastest.days === 0 ? 'Finished in a day' : `${review.fastest.days} ${review.fastest.days === 1 ? 'day' : 'days'}`} />}
              {review.favouriteGenre && <Stat index={n++} label="Favourite genre" value={review.favouriteGenre.name} sub={`${review.favouriteGenre.count} ${review.favouriteGenre.count === 1 ? 'read' : 'reads'}`} />}
              {review.favouriteAuthor && <Stat index={n++} label="Favourite author" value={review.favouriteAuthor.name} sub={`${review.favouriteAuthor.count} ${review.favouriteAuthor.count === 1 ? 'read' : 'reads'}`} />}
              {review.rereads > 0 && <Stat index={n++} label="Re-reads" value={String(review.rereads)} sub="Old favourites revisited" />}
            </section>

            {review.formats.length > 0 && (
              <section className="yir-in" style={{ ['--i' as string]: n++ }}>
                <div className="section-title">How you read</div>
                <div className="glass-card" style={{ display: 'flex', justifyContent: 'space-around', gap: 8 }}>
                  {review.formats.map(f => (
                    <div key={f.format} style={{ textAlign: 'center' }}>
                      <div style={{ fontFamily: 'var(--font-display)', fontSize: 32, color: 'var(--gold)', fontVariantNumeric: 'tabular-nums' }}>{f.count}</div>
                      <div style={{ fontSize: 13, color: 'var(--text2)' }}>{FORMAT_LABEL[f.format]}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {review.first && review.last && (
              <section className="yir-in" style={{ ['--i' as string]: n++, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                <Highlight label="First book of the year" r={review.first} />
                {review.readsCount > 1 && <Highlight label="Last book of the year" r={review.last} />}
              </section>
            )}

            <section className="yir-in" style={{ ['--i' as string]: n++ }}>
              <div className="section-title">Everything you read</div>
              <div data-testid="yir-mosaic" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {review.reads.map((r, i) => <Cover key={`${r.book.id}-${r.date_finished}-${i}`} book={r.book} size={56} />)}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
