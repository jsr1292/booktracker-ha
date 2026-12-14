import React, { useEffect, useState } from 'react';
import type { Book } from '../types';
import { fetchAuthorWorks, fetchWorkRatings, getCoverUrl, resolveAuthorKey, type OLWork } from '../lib/openLibrary';
import { haptics } from '../lib/haptics';
import { readsOf } from '../lib/bookFields';
import { startReread, updateBook } from '../lib/db';

interface Props {
  book: Book;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
  openLibraryKey?: string;
  onAddBook?: (data: Partial<Book>) => void;
  onSaveProgress?: (page: number) => Promise<Book>;
  onMarkFinished?: () => Promise<Book>;
  /** Called after a reading-history change, with the updated book, so the caller can refresh. */
  onReread?: (book: Book) => void | Promise<void>;
  onOpenSeries?: (series: string) => void;
  onOpenTag?: (tag: string) => void;
}

const FORMAT_LABEL = { paper: 'Paper', ebook: 'Ebook', audio: 'Audio' } as const;

const chipStyle: React.CSSProperties = {
  minHeight: 44, padding: '0 14px', border: '1px solid transparent', cursor: 'pointer',
  fontFamily: 'var(--font-ui)', display: 'inline-flex', alignItems: 'center',
};

function renderStars(rating: number | null): string {
  if (!rating) return '—';
  return '★'.repeat(rating) + '☆'.repeat(5 - rating);
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
  });
}

export default function BookDetailSheet({ book, onEdit, onDelete, onClose, openLibraryKey, onAddBook, onSaveProgress, onMarkFinished, onReread, onOpenSeries, onOpenTag }: Props) {
  const [pageInput, setPageInput] = useState(book.current_page?.toString() ?? '');
  const [progressError, setProgressError] = useState<string | null>(null);
  useEffect(() => setPageInput(book.current_page?.toString() ?? ''), [book.id, book.current_page]);
  const badge = book.status === 'reading' ? { cls: 'badge-green', text: 'Reading', emoji: '📖' }
    : book.status === 'planned' ? { cls: 'badge-blue', text: 'Planned', emoji: '📋' }
    : book.status === 'abandoned' ? { cls: 'badge-red', text: 'Abandoned', emoji: '❌' }
    : { cls: 'badge-gold', text: 'Finished', emoji: '✅' };

  const [olRatings, setOlRatings] = useState<{ average: number | null; count: number | null } | null>(null);
  const [authorWorks, setAuthorWorks] = useState<OLWork[]>([]);
  const [authorWorksLoading, setAuthorWorksLoading] = useState(false);

  const [rereadError, setRereadError] = useState<string | null>(null);
  const [rereading, setRereading] = useState(false);
  const tags = book.tags ?? [];
  const pastReads = book.past_reads ?? [];
  const readCount = readsOf(book).length;
  useEffect(() => setRereadError(null), [book.id]);

  useEffect(() => {
    setOlRatings(null);
    if (!openLibraryKey) return;
    let cancelled = false;
    fetchWorkRatings(openLibraryKey)
      .then(r => { if (!cancelled) setOlRatings({ average: r.average, count: r.count }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openLibraryKey]);

  const handleReread = async () => {
    if (book.id == null || rereading) return;
    if (!window.confirm('Start reading this book again? Your current read is saved to its reading history.')) return;
    setRereading(true);
    setRereadError(null);
    try {
      const updated = await startReread(book.id);
      await onReread?.(updated);
    } catch (error) {
      setRereadError(error instanceof Error ? error.message : 'Could not start a re-read');
    } finally {
      setRereading(false);
    }
  };

  const handleRemoveRead = async (index: number) => {
    if (book.id == null || rereading) return;
    if (!window.confirm('Remove this read from reading history?')) return;
    setRereading(true);
    setRereadError(null);
    try {
      const updated = await updateBook(book.id, { past_reads: pastReads.filter((_, i) => i !== index) });
      await onReread?.(updated);
    } catch (error) {
      setRereadError(error instanceof Error ? error.message : 'Could not remove read');
    } finally {
      setRereading(false);
    }
  };

  useEffect(() => {
    if (!book.author) return;
    let cancelled = false;
    setAuthorWorksLoading(true);
    resolveAuthorKey(book.author)
      .then(authorKey => {
        if (!authorKey || cancelled) { setAuthorWorksLoading(false); return; }
        return fetchAuthorWorks(authorKey, openLibraryKey, 10);
      })
      .then(works => { if (works && !cancelled) { setAuthorWorks(works); setAuthorWorksLoading(false); } })
      .catch(() => { if (!cancelled) setAuthorWorksLoading(false); });
    return () => { cancelled = true; };
  }, [book.author, openLibraryKey]);

  function handleAddWork(work: OLWork) {
    if (!onAddBook) return;
    onAddBook({
      title: work.title,
      author: book.author ?? undefined,
      cover_url: work.coverId ? getCoverUrl(work.coverId, 'M') ?? undefined : undefined,
      description: work.description ?? undefined,
      status: 'planned',
      openlibrary_key: work.key,
    });
  }

  const handleDelete = () => {
    onDelete(); // handleDeleteBook in App.tsx shows confirm dialog
  };

  return (
    <div style={{ padding: '8px 20px 24px' }}>
      {/* Cover + title block */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 20 }}>
        {book.cover_url ? (
          <img
            src={book.cover_url}
            alt={book.title}
            style={{ width: 80, height: 120, objectFit: 'cover', borderRadius: 'var(--r-xs)', flexShrink: 0, boxShadow: '0 4px 20px rgba(0,0,0,0.35)' }}
          />
        ) : (
          <div style={{ width: 80, height: 120, background: 'var(--fill-1)', borderRadius: 'var(--r-xs)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36 }}>📖</div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 15, color: 'var(--text)', marginBottom: 6, lineHeight: 1.3 }}>{book.title}</h2>
          <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 8 }}>{book.author}</div>
          {book.rating && (
            <div style={{ fontSize: 14, color: 'var(--gold)', marginBottom: 6 }} className="stars">
              {renderStars(book.rating)}
            </div>
          )}
          {olRatings && olRatings.average && (
            <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 6 }}>
              <span style={{ color: 'var(--gold)' }}>★ {olRatings.average.toFixed(1)}</span>
              {olRatings.count ? <> · {olRatings.count.toLocaleString()} ratings on Open Library</> : <> · on Open Library</>}
            </div>
          )}
          {book.series && (
            onOpenSeries ? (
              <button type="button" onClick={() => onOpenSeries(book.series!)}
                style={{ background: 'none', border: 'none', padding: 0, minHeight: 44, color: 'var(--gold)', fontSize: 12, fontFamily: 'var(--font-ui)', cursor: 'pointer', textAlign: 'left', display: 'block' }}>
                {book.series_index != null ? `Book ${book.series_index} · ` : ''}{book.series}
              </button>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--gold)', marginBottom: 6 }}>{book.series_index != null ? `Book ${book.series_index} · ` : ''}{book.series}</div>
            )
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <span className={`badge ${badge.cls}`}>{badge.emoji} {badge.text}</span>
            {book.format && <span className="badge badge-blue">{FORMAT_LABEL[book.format]}</span>}
          </div>
        </div>
      </div>

      {book.status === 'reading' && (
        <div style={{ marginBottom: 16 }}>
          {book.current_page != null && <>
            <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 5 }}>p. {book.current_page}{book.pages ? ` / ${book.pages}` : ''}</div>
            {book.pages && <div role="progressbar" aria-valuenow={book.current_page} aria-valuemax={book.pages} style={{ height: 4, background: 'var(--fill-2)', borderRadius: 'var(--r-pill)', overflow: 'hidden' }}>
              <div style={{ width: `${Math.min(100, book.current_page / book.pages * 100)}%`, height: '100%', background: 'var(--gold)' }} />
            </div>}
          </>}
          {onSaveProgress && <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <label style={{ flex: 1, fontSize: 11, color: 'var(--text2)' }}>Current page
              <input value={pageInput} inputMode="numeric" enterKeyHint="done" onChange={e => setPageInput(e.target.value.replace(/\D/g, ''))}
                style={{ display: 'block', minHeight: 44, width: '100%', marginTop: 4, padding: '0 12px', background: 'var(--fill-1)', color: 'var(--text)', border: '1px solid var(--glass-stroke)', borderRadius: 'var(--r-sm)' }} />
            </label>
            <button type="button" className="btn-gold" style={{ alignSelf: 'flex-end', flexShrink: 0 }} onClick={async () => {
              const n = Number(pageInput);
              if (!Number.isSafeInteger(n) || n <= 0) { setProgressError('Enter a positive page number'); return; }
              try { await onSaveProgress(n); setProgressError(null); } catch (error) { setProgressError(error instanceof Error ? error.message : 'Could not save progress'); }
            }}>Save progress</button>
          </div>}
          {progressError && <div style={{ color: 'var(--red)', fontSize: 12, marginTop: 4 }}>{progressError}</div>}
          {book.pages && book.current_page != null && book.current_page >= book.pages && onMarkFinished &&
            <button type="button" className="btn-gold" style={{ marginTop: 8, width: '100%', justifyContent: 'center' }} onClick={async () => {
              try { await onMarkFinished(); setProgressError(null); }
              catch (error) { setProgressError(error instanceof Error ? error.message : 'Could not mark as finished'); }
            }}>Mark as finished</button>}
        </div>
      )}

      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {tags.map(tag => onOpenTag ? (
            <button key={tag} type="button" className="badge badge-gold" style={chipStyle} onClick={() => onOpenTag(tag)}>{tag}</button>
          ) : (
            <span key={tag} className="badge badge-gold">{tag}</span>
          ))}
        </div>
      )}

      {book.status === 'finished' && book.id != null && (
        <div style={{ marginBottom: 16 }}>
          <button type="button" className="btn-ghost" disabled={rereading} style={{ minHeight: 44, width: '100%', justifyContent: 'center' }} onClick={handleReread}>
            {rereading ? 'Starting...' : '↻ Read again'}
          </button>
        </div>
      )}
      {rereadError && <div role="alert" style={{ color: 'var(--red)', fontSize: 12, marginBottom: 12 }}>{rereadError}</div>}

      {/* Metadata grid */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16 }}>
        {book.pages && <MetaItem label="Pages" value={`${book.pages}`} />}
        {book.genre && <MetaItem label="Genre" value={book.genre} />}
        {book.language && <MetaItem label="Language" value={book.language} />}
        {book.date_started && <MetaItem label="Started" value={formatDate(book.date_started)} />}
        {book.date_finished && <MetaItem label="Finished" value={formatDate(book.date_finished)} />}
      </div>

      {pastReads.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 6, fontFamily: 'var(--font-ui)' }}>
            Reading history · Read {readCount === 1 ? 'once' : `${readCount} times`}
          </div>
          <ul className="glass-panel" style={{ listStyle: 'none', padding: '4px 12px' }}>
            {pastReads.map((r, i) => (
              <li key={`${r.date_finished}-${i}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '2px 0', fontSize: 12, color: 'var(--text2)', borderTop: i ? '1px solid var(--glass-stroke)' : 'none' }}>
                <span>{r.date_started ? `${formatDate(r.date_started)} – ` : 'Finished '}{formatDate(r.date_finished)}</span>
                <span style={{ color: 'var(--gold)', flexShrink: 0 }} aria-label={r.rating ? `${r.rating} out of 5` : undefined}>{r.rating ? '★'.repeat(r.rating) : '—'}</span>
                <button type="button" className="btn-ghost" disabled={rereading}
                  aria-label={`Remove read from ${r.date_started ? `${formatDate(r.date_started)} – ` : ''}${formatDate(r.date_finished)}`}
                  onClick={() => void handleRemoveRead(i)}
                  style={{ minWidth: 44, minHeight: 44, flexShrink: 0, fontSize: 18 }}>×</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Description */}
      {book.description && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 6, fontFamily: 'var(--font-ui)' }}>Description</div>
          <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.7, background: 'var(--glass-1)', padding: '10px 12px', borderRadius: 'var(--r-md)', border: '1px solid var(--glass-stroke)', boxShadow: 'var(--glass-highlight)' }}>
            {book.description.length > 400 ? book.description.slice(0, 400) + '...' : book.description}
          </div>
        </div>
      )}

      {/* Notes */}
      {book.notes && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 6, fontFamily: 'var(--font-ui)' }}>Notes</div>
          <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.7, background: 'var(--glass-1)', padding: '10px 12px', borderRadius: 'var(--r-md)', border: '1px solid var(--glass-stroke)', boxShadow: 'var(--glass-highlight)' }}>
            {book.notes}
          </div>
        </div>
      )}

      {/* More by this author */}
      {(authorWorksLoading || authorWorks.length > 0) && book.author && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 8, fontFamily: 'var(--font-ui)', display: 'flex', alignItems: 'center', gap: 6 }}>
            More by <span style={{ color: 'var(--gold)' }}>{book.author}</span>
          </div>
          {authorWorksLoading ? (
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8 }}>
              {[1,2,3,4].map(i => <div key={i} style={{ width: 84, height: 114, background: 'var(--fill-1)', borderRadius: 'var(--r-xs)', flexShrink: 0 }} />)}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8, scrollSnapType: 'x mandatory' }}>
              {authorWorks.map(work => (
                <AuthorWorkCard key={work.key} work={work} onAdd={() => handleAddWork(work)} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Footer actions */}
      <div style={{ display: 'flex', gap: 10, paddingTop: 4 }}>
        <button
          onClick={onEdit}
          style={{ flex: 1, minHeight: 44, borderRadius: 'var(--r-sm)', background: 'rgba(201,168,76,0.1)', border: '1px solid rgba(201,168,76,0.3)', color: 'var(--gold)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-ui)', transition: 'all 0.15s' }}
          onMouseOver={e => (e.currentTarget.style.background = 'rgba(201,168,76,0.2)')}
          onMouseOut={e => (e.currentTarget.style.background = 'rgba(201,168,76,0.1)')}
        >
          ✎ Edit
        </button>
        <button
          onClick={handleDelete}
          style={{ flex: 1, minHeight: 44, borderRadius: 'var(--r-sm)', background: 'rgba(255,77,106,0.15)', border: '1px solid rgba(255,77,106,0.4)', color: '#ff4d6a', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-ui)', transition: 'all 0.15s' }}
          onMouseOver={e => (e.currentTarget.style.background = 'rgba(255,77,106,0.25)')}
          onMouseOut={e => (e.currentTarget.style.background = 'rgba(255,77,106,0.15)')}
        >
          ✕ Delete
        </button>
      </div>
    </div>
  );
}

function AuthorWorkCard({ work, onAdd }: { work: OLWork; onAdd: () => void }) {
  const [showTip, setShowTip] = useState(false);
  const coverUrl = work.coverId ? getCoverUrl(work.coverId, 'S') : null;

  return (
    <div
      style={{ width: 84, flexShrink: 0, scrollSnapAlign: 'start', display: 'flex', flexDirection: 'column', gap: 4, cursor: 'pointer' }}
      onClick={() => setShowTip(true)}
      onMouseEnter={() => setShowTip(true)}
      onMouseLeave={() => setShowTip(false)}
    >
      <div style={{ width: '100%', height: 114, background: 'var(--fill-1)', borderRadius: 'var(--r-xs)', position: 'relative', overflow: 'hidden' }}>
        {coverUrl ? (
          <img src={coverUrl} alt={work.title} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>📖</div>
        )}
        <button
          onClick={e => { e.stopPropagation(); onAdd(); }}
          style={{ position: 'absolute', top: 0, right: 0, width: 36, height: 36, background: 'var(--glass-3)', backdropFilter: 'blur(var(--blur-2))', WebkitBackdropFilter: 'blur(var(--blur-2))', border: 'none', borderRadius: '0 var(--r-xs) 0 var(--r-xs)', color: 'var(--text)', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}
          aria-label={`Add ${work.title}`}
        >+</button>
      </div>
      <div style={{ overflow: 'hidden' }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.3 }}>{work.title}</div>
        {work.year && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{work.year}</div>}
      </div>
    </div>
  );
}

function MetaItem({ label, value }: { label: string; value: string | null | undefined }) {
  if (value == null) return null;
  return (
    <div style={{ background: 'var(--glass-1)', borderRadius: 'var(--r-md)', padding: '8px 10px', border: '1px solid var(--glass-stroke)', boxShadow: 'var(--glass-highlight)' }}>
      <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 3, fontFamily: 'var(--font-ui)' }}>{label}</div>
      <div style={{ fontSize: 12, color: 'var(--text)' }}>{value}</div>
    </div>
  );
}
