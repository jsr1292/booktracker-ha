import { readsOf } from '../lib/bookFields';
import type { Book } from '../types';

interface Props { books: Book[]; }

function formatMonth(dateStr: string): string {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

type TimelineRead = Book & { isReread: boolean };
function groupByMonth(books: Book[]): Map<string, TimelineRead[]> {
  const map = new Map<string, TimelineRead[]>();
  for (const b of books.flatMap(book => readsOf(book).map(read => ({ ...book, ...read })))) {
    const k = b.date_finished.substring(0, 7);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(b);
  }
  return new Map([...map.entries()].sort((a, b) => b[0].localeCompare(a[0])));
}

function getUndated(books: Book[]): Book[] {
  return books.filter(b => b.status !== 'finished' || !b.date_finished);
}

export default function ReadingTimeline({ books }: Props) {
  const grouped = groupByMonth(books);
  const undated = getUndated(books);
  const readCount = [...grouped.values()].reduce((count, reads) => count + reads.length, 0);

  if (!books.length) {
    return (
      <div className="glass-card" style={{ textAlign: 'center', padding: '40px 20px' }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>📅</div>
        <p style={{ fontSize: 12, color: 'var(--text2)' }}>No reading history yet</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 15, color: 'var(--text)' }}>Reading Timeline</div>
        <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{readCount} reads across {grouped.size} months</div>
      </div>

      {[...grouped.entries()].map(([month, monthBooks], idx) => (
        <div key={month}>
          {/* Month header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <div className={`timeline-dot ${idx === 0 ? 'active' : ''}`} />
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text2)' }}>
              {formatMonth(monthBooks[0].date_finished ?? '')}
            </span>
            <div style={{ flex: 1, height: 1, background: 'var(--glass-stroke)' }} />
            <span style={{ fontSize: 11, color: 'var(--gold)', fontFamily: 'var(--font-ui)' }}>
              {monthBooks.length}
            </span>
          </div>

          {/* Books */}
          <div style={{ marginLeft: 16, borderLeft: '1px solid var(--glass-stroke)', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {monthBooks.map((book, readIndex) => (
              <div key={`${book.id}-${readIndex}`} className="book-card" style={{ padding: '10px 14px' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span style={{ fontSize: 16 }}>📖</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{book.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{book.author}</div>
                    {book.isReread && <span className="badge-gold">Re-read</span>}
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    {book.rating ? (
                      <span className="stars" style={{ fontSize: 11 }}>{'★'.repeat(book.rating)}</span>
                    ) : null}
                    {book.pages && (
                      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{book.pages}p</div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Books with no finish date go last */}
      {undated.length > 0 && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <div className="timeline-dot" style={{ background: 'var(--text3)' }} />
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text2)' }}>
              Not finished yet
            </span>
            <div style={{ flex: 1, height: 1, background: 'var(--glass-stroke)' }} />
            <span style={{ fontSize: 11, color: 'var(--gold)', fontFamily: 'var(--font-ui)' }}>
              {undated.length}
            </span>
          </div>
          <div style={{ marginLeft: 16, borderLeft: '1px solid var(--glass-stroke)', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {undated.map((book) => (
              <div key={book.id} className="book-card" style={{ padding: '10px 14px' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span style={{ fontSize: 16 }}>📖</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{book.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{book.author}</div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    {book.rating ? (
                      <span className="stars" style={{ fontSize: 11 }}>{'★'.repeat(book.rating)}</span>
                    ) : null}
                    {book.pages && (
                      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{book.pages}p</div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
