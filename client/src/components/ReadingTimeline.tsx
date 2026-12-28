import { readsOf } from '../lib/bookFields';
import type { Book } from '../types';
import ReadRow from './ReadRow';
import './ReadingTimeline.css';

interface Props { books: Book[]; onBookClick?: (book: Book) => void }

function formatMonth(dateStr: string): string {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

const STATUS = { reading: 'Reading', planned: 'Planned', abandoned: 'Abandoned', finished: 'Finished, no date' };

export default function ReadingTimeline({ books, onBookClick }: Props) {
  const reads = books.flatMap(book => readsOf(book).map(read => ({ book, read })))
    .sort((a, b) => b.read.date_finished.localeCompare(a.read.date_finished));
  const months = new Map<string, typeof reads>();
  for (const entry of reads) {
    const key = entry.read.date_finished.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key)!.push(entry);
  }
  const undated = books.filter(b => b.status !== 'finished' || !b.date_finished);

  if (!books.length) return <p className="st-timeline__summary">No reading history yet.</p>;

  return (
    <div className="st-timeline">
      <p className="st-timeline__summary">
        {reads.length} {reads.length === 1 ? 'read' : 'reads'} across {months.size} {months.size === 1 ? 'month' : 'months'}
      </p>
      {[...months].map(([month, entries]) => (
        <section key={month}>
          <h2>{formatMonth(`${month}-01`)}</h2>
          {entries.map(({ book, read }, index) => (
            <ReadRow key={`${book.id}-${index}`} book={book} onClick={onBookClick} reread={read.isReread} rating={read.rating}
              meta={[book.author, book.pages ? `${book.pages} pages` : null]} />
          ))}
        </section>
      ))}
      {undated.length > 0 && (
        <section>
          <h2>Not finished yet</h2>
          {undated.map(book => (
            <ReadRow key={book.id} book={book} onClick={onBookClick} rating={book.rating}
              meta={[STATUS[book.status], book.author]} />
          ))}
        </section>
      )}
    </div>
  );
}
