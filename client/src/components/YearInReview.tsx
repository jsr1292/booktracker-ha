import { useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from '../types';
import { pushOverlay } from '../lib/overlayHistory';
import { computeYearReview, yearsWithReads, type Format, type YearRead } from '../lib/yearReview';
import Cover from './Cover';
import Icon from './Icon';
import './ScreenHeader.css';
import './YearInReview.css';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FORMAT_LABEL: Record<Format, string> = { paper: 'Paper', ebook: 'E-book', audio: 'Audio' };

const formatDay = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="yir-row">
      <div className="yir-label">{label}</div>
      <div className="yir-value">{value}</div>
      {sub && <div className="yir-sub">{sub}</div>}
    </div>
  );
}

function Highlight({ label, r }: { label: string; r: YearRead }) {
  return (
    <div className="yir-row yir-row--book">
      <Cover book={r.book} className="yir-cover--rated" />
      <div className="yir-text">
        <div className="yir-label">{label}</div>
        <div className="yir-value">{r.book.title}</div>
        <div className="yir-sub">{formatDay(r.date_finished)}</div>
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
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  useEffect(() => pushOverlay(() => latestClose.current()), []);
  const years = useMemo(() => yearsWithReads(books), [books]);
  const [picked, setPicked] = useState<number | null>(initialYear ?? null);
  const year = picked ?? years[0] ?? initialYear ?? new Date().getFullYear();
  const review = useMemo(() => computeYearReview(books, year), [books, year]);
  const maxMonth = Math.max(1, ...review.months);
  const pickerYears = years.length ? years : [year];

  return (
    <div className="yir" role="dialog" aria-modal="true" aria-label={`${year} in books`}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <div className="yir-bar">
        <button ref={backButton} type="button" className="header-button" aria-label="Back" onClick={onClose}><Icon name="back" /></button>
        {pickerYears.length > 1 && (
          <div className="segmented yir-years" role="group" aria-label="Year">
            {pickerYears.map(y => (
              <button key={y} type="button" className={`segmented-item${y === year ? ' active' : ''}`} aria-pressed={y === year} onClick={() => setPicked(y)}>{y}</button>
            ))}
          </div>
        )}
      </div>

      <div className="yir-body">
        <h1 className="yir-heading">Your {year} in books</h1>
        {review.readsCount === 0 ? (
          <div className="yir-empty">
            <h2>No finished books yet</h2>
            <p>Finish a book and your year in books will start to take shape here.</p>
          </div>
        ) : (
          <>
            <div className="yir-totals yir-in">
              <div>
                <div data-testid="yir-reads" className="yir-reads">{review.readsCount}</div>
                <div className="yir-sub">{review.readsCount === 1 ? 'book read' : 'books read'}</div>
              </div>
              {review.pages > 0 && (
                <div>
                  <div data-testid="yir-pages" className="yir-pages">{review.pages.toLocaleString('en-US')}</div>
                  <div className="yir-sub">pages turned</div>
                </div>
              )}
            </div>

            <section className="yir-in">
              <h2 className="yir-title">Month by month</h2>
              <div className="yir-months">
                {review.months.map((c, i) => (
                  <div key={i} className="yir-month" role="img" aria-label={`${MONTH_NAMES[i]}: ${c} ${c === 1 ? 'read' : 'reads'}`}>
                    <span className="yir-month__count">{c > 0 ? c : ''}</span>
                    {c > 0 && <i style={{ height: `${Math.max(8, (c / maxMonth) * 70)}%` }} />}
                    <span>{MONTHS[i]}</span>
                  </div>
                ))}
              </div>
            </section>

            {review.topRated.length > 0 && (
              <section className="yir-in">
                <h2 className="yir-title">Top rated</h2>
                <div className="yir-list">
                  {review.topRated.map((r, i) => (
                    <div key={`${r.book.id}-${r.date_finished}-${i}`} className="yir-row yir-row--book">
                      <Cover book={r.book} className="yir-cover--rated" />
                      <div className="yir-text">
                        <div className="yir-value">{r.book.title}</div>
                        {r.book.author && <div className="yir-sub">{r.book.author}</div>}
                      </div>
                      <div className="yir-score" aria-label={`${r.rating} out of 5`}><Icon name="star" size={15} />{r.rating}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="yir-list yir-in">
              {review.longest && <Stat label="Longest book" value={review.longest.book.title} sub={`${review.longest.pages!.toLocaleString('en-US')} pages`} />}
              {review.shortest && review.shortest !== review.longest && <Stat label="Shortest book" value={review.shortest.book.title} sub={`${review.shortest.pages!.toLocaleString('en-US')} pages`} />}
              {review.fastest && <Stat label="Fastest read" value={review.fastest.book.title} sub={review.fastest.days === 0 ? 'Finished in a day' : `${review.fastest.days} ${review.fastest.days === 1 ? 'day' : 'days'}`} />}
              {review.favouriteGenre && <Stat label="Favourite genre" value={review.favouriteGenre.name} sub={`${review.favouriteGenre.count} ${review.favouriteGenre.count === 1 ? 'read' : 'reads'}`} />}
              {review.favouriteAuthor && <Stat label="Favourite author" value={review.favouriteAuthor.name} sub={`${review.favouriteAuthor.count} ${review.favouriteAuthor.count === 1 ? 'read' : 'reads'}`} />}
              {review.rereads > 0 && <Stat label="Re-reads" value={String(review.rereads)} sub="Old favourites revisited" />}
            </section>

            {review.formats.length > 0 && (
              <section className="yir-in">
                <h2 className="yir-title">How you read</h2>
                <div className="yir-formats">
                  {review.formats.map(f => (
                    <div key={f.format}>
                      <div className="yir-pages">{f.count}</div>
                      <div className="yir-sub">{FORMAT_LABEL[f.format]}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {review.first && review.last && (
              <section className="yir-list yir-in">
                <Highlight label="First book of the year" r={review.first} />
                {review.readsCount > 1 && <Highlight label="Last book of the year" r={review.last} />}
              </section>
            )}

            <section className="yir-in">
              <h2 className="yir-title">Everything you read</h2>
              <div data-testid="yir-mosaic" className="yir-mosaic">
                {review.reads.map((r, i) => <Cover key={`${r.book.id}-${r.date_finished}-${i}`} book={r.book} className="yir-cover--mosaic" />)}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
