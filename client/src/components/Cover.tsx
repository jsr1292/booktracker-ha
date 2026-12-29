import { useState } from 'react';
import type { Book } from '../types';
import { checkImage, coverAt, otherGoogleSize } from '../lib/coverImage';
import './Cover.css';

export { coverAt } from '../lib/coverImage';

export default function Cover({ book, className = '', size = 'M', label }: {
  book: Pick<Book, 'title'|'author'|'cover_url'>; className?: string; size?: 'S'|'M'|'L'; label?: boolean;
}): JSX.Element {
  const src = book.cover_url ? coverAt(book.cover_url, size) : '';
  const [failed, setFailed] = useState<string | null>(null);
  const hash = Array.from(book.title).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % 6;
  const onLoad = ({ naturalWidth, naturalHeight }: HTMLImageElement) => {
    if (naturalWidth <= 1) setFailed(src);
    else if (otherGoogleSize(src, naturalWidth, naturalHeight)) void checkImage(src).then(result => { if (result === 'broken') setFailed(src); });
  };
  return <div className={`book-cover book-cover--${hash} ${className}`}>
    {src && failed !== src ? <img src={src} alt={label ? book.title : ''} loading="lazy"
      onError={() => setFailed(src)} onLoad={event => onLoad(event.currentTarget)} />
      : <div className="book-cover__fallback" aria-hidden={!label}>
        {label !== false && <><span className="book-cover__title">{book.title}</span><span className="book-cover__author">{book.author}</span></>}
      </div>}
  </div>;
}
