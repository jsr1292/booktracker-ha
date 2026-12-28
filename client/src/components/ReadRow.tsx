import type { Book } from '../types';
import Cover from './Cover';
import './ReadRow.css';

interface Props {
  book: Book;
  meta?: (string | null | undefined)[];
  reread?: boolean;
  rating?: number | null;
  onClick?: (book: Book) => void;
}

/** One book in a list on Stats: cover, title, a line of text and its stars. */
export default function ReadRow({ book, meta = [], reread, rating, onClick }: Props) {
  const text = meta.filter(Boolean).join(' · ');
  return (
    <button type="button" className="st-read" onClick={() => onClick?.(book)}>
      <span className="st-read__cover" aria-hidden="true"><Cover book={book} size="S" label={false} /></span>
      <span className="st-read__text">
        <span className="st-read__title">{book.title}</span>
        {text && <span className="st-read__meta">{text}</span>}
        {reread && <span className="st-read__meta">Re-read</span>}
      </span>
      {!!rating && <span className="st-read__stars" role="img" aria-label={`${rating} out of 5`}>{'★'.repeat(rating)}</span>}
    </button>
  );
}
