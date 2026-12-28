import type { Book } from '../types';
import { readsOf } from '../lib/bookFields';
import { shelfLayout } from '../lib/shelf';
import Cover from './Cover';
import './GoalShelf.css';

export default function GoalShelf({ books, year, goal }: { books: Book[]; year: number; goal: number }): JSX.Element {
  const reads = books.flatMap(book => readsOf(book).filter(read => read.date_finished.startsWith(`${year}-`)).map(read => ({ book, date: read.date_finished })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.book.title.localeCompare(b.book.title));
  const layout = shelfLayout(reads.length, goal);
  const shown = layout.covers ? reads.slice(-layout.covers) : [];
  const label = `${reads.length} of ${goal} books in ${year}`;
  return <div className="goal-shelf">
    {layout.bar && <div className="goal-shelf__bar" role="progressbar" aria-label={`Reading goal for ${year}`} aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(reads.length, goal)} aria-valuetext={label}>
      <span style={{ width: `${Math.min(100, reads.length / goal * 100)}%` }}/>
    </div>}
    <div className="goal-shelf__slots" role="img" aria-label={label}>
      {shown.map(({ book, date }, index) => <Cover key={`${book.id}-${date}-${index}`} book={book} size="S" label={false}/>)}
      {Array.from({ length: layout.empty }, (_, index) => <span className="goal-shelf__empty" key={index} aria-hidden="true"/>)}
    </div>
  </div>;
}
