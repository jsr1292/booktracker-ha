// Plain SVG/CSS charts.
import type { Book, Stats } from '../types';
import './Charts.css';

interface Props {
  stats: Stats;
  books: Book[];
}

const monthOf = (date: string, withYear = false) => {
  const [y, m] = date.split('-').map(Number);
  return new Date(y, m - 1).toLocaleDateString('en-US', withYear ? { month: 'short', year: 'numeric' } : { month: 'short' });
};

function Section({ title, sub, children }: { title: string; sub: string; children?: React.ReactNode }) {
  return (
    <section className="st-chart">
      <h2>{title}</h2>
      <p>{sub}</p>
      {children}
    </section>
  );
}

// HTML rather than SVG: stretched SVGs distort any text in them.
function Columns({ data }: { data: { key: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map(d => d.value));
  // Twelve month labels don't fit a phone's width, so show every other one.
  const labelEvery = Math.ceil(data.length / 6);
  return (
    <ul className="st-cols">
      {data.map((d, i) => (
        <li key={d.key}>
          <span className="st-col__value">{d.value > 0 ? d.value : ''}</span>
          <span className="st-col__area">
            <span data-bar className="st-col__bar" style={{ height: `${(d.value / max) * 100}%` }} />
          </span>
          <span data-label className="st-col__label">{i % labelEvery === 0 ? d.label : ''}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Pages over time (cumulative line) ───────────────────────────────────
function PagesOverTime({ books }: { books: Book[] }) {
  const sorted = books.filter(b => b.date_finished && b.pages)
    .sort((a, b) => a.date_finished!.localeCompare(b.date_finished!));
  let total = 0;
  const points = sorted.map(b => (total += b.pages!));
  if (!points.length) return <Section title="Pages over time" sub="No page counts yet." />;

  const line = points.map((value, i) => `${points.length === 1 ? 100 : (i / (points.length - 1)) * 100},${100 - (value / total) * 100}`);
  if (points.length === 1) line.unshift('0,100');
  return (
    <Section title="Pages over time" sub={`${total.toLocaleString('en-US')} pages · ${points.length} ${points.length === 1 ? 'book' : 'books'}`}>
      <svg className="st-line" viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
        aria-label={`Total pages read, rising to ${total.toLocaleString('en-US')}`}>
        {[0, 50, 100].map(y => <line key={y} className="st-line__grid" x1="0" x2="100" y1={y} y2={y} />)}
        <polyline className="st-line__series" points={line.join(' ')} />
      </svg>
      <div className="st-line__ends">
        <span>{monthOf(sorted[0].date_finished!, true)}</span>
        <span>{monthOf(sorted[sorted.length - 1].date_finished!, true)}</span>
      </div>
    </Section>
  );
}

function MonthlyChart({ books }: { books: Book[] }) {
  const months = new Map<string, number>();
  for (const b of books) {
    if (!b.date_finished) continue;
    const month = b.date_finished.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + 1);
  }
  const data = [...months].sort((a, b) => a[0].localeCompare(b[0])).slice(-12)
    .map(([month, value]) => ({ key: month, label: monthOf(month), value }));
  if (!data.length) return null;
  return <Section title="Books by month" sub="Books finished per month"><Columns data={data} /></Section>;
}

function GenreChart({ stats }: { stats: Stats }) {
  const data = [...(stats.genre_distribution ?? [])].sort((a, b) => b.count - a.count).slice(0, 8);
  if (!data.length) return null;
  const max = data[0].count;
  return (
    <Section title="Genres" sub={data.length === 1 ? '1 genre' : `${data.length} genres`}>
      <ul className="st-genres">
        {data.map(g => (
          <li key={g.genre}>
            <span className="st-genre__name">{g.genre}</span>
            <span>{g.count}</span>
            <span className="st-genre__track" aria-hidden="true"><span style={{ width: `${(g.count / max) * 100}%` }} /></span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function RatingChart({ books }: { books: Book[] }) {
  const rated = books.filter(b => b.rating != null);
  if (!rated.length) return <Section title="Ratings" sub="No ratings yet." />;
  const data = [1, 2, 3, 4, 5].map(n => ({ key: String(n), label: '★'.repeat(n), value: rated.filter(b => b.rating === n).length }));
  return (
    <Section title="Ratings" sub={`${rated.length} rated ${rated.length === 1 ? 'book' : 'books'}`}>
      <Columns data={data} />
    </Section>
  );
}

export default function Charts({ stats, books }: Props) {
  const finished = books.filter(b => b.status === 'finished');
  return (
    <div>
      <PagesOverTime books={finished} />
      <MonthlyChart books={finished} />
      <GenreChart stats={stats} />
      <RatingChart books={finished} />
    </div>
  );
}
