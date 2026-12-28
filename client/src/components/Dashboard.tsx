import { useState } from 'react';
import { countReadsInYear } from '../lib/bookFields';
import type { Book } from '../types';
import AnimatedCounter from './AnimatedCounter';
import ModalPortal from './ModalPortal';
import ScreenHeader, { HeaderButton } from './ScreenHeader';

interface Props {
  books: Book[];
  readingGoal: number;
  onSaveGoal: (goal: number) => Promise<void>;
  onAddBook: () => void;
  onBookClick: (book: Book) => void;
  onSaveProgress: (book: Book, page: number | null) => Promise<void>;
  onFinishBook: (book: Book) => Promise<void>;
  onOpenLibrary: (status?: Book['status']) => void;
  onOpenStats: () => void;
  onOpenAccount: () => void;
}

export default function Dashboard({ books, readingGoal, onSaveGoal, onBookClick, onOpenLibrary, onOpenAccount }: Props) {
  const [showGoal, setShowGoal] = useState(false);
  const [goalInput, setGoalInput] = useState(String(readingGoal));
  const [goalError, setGoalError] = useState<string | null>(null);
  const currentYear = new Date().getFullYear();

  const currentlyReading = books.filter(b => b.status === 'reading');
  const finished = books.filter(b => b.status === 'finished')
    .sort((a, b) => (b.date_finished ?? '').localeCompare(a.date_finished ?? ''));

  const yearFinished = countReadsInYear(books, currentYear);

  const goal = readingGoal;
  const goalProgress = Math.min(yearFinished / goal, 1);
  const goalPct = Math.round(goalProgress * 100);

  return (
    <div>
    <ScreenHeader title="Reading" actions={<HeaderButton icon="user" label="Account" onClick={onOpenAccount} />} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>

      {/* ── HERO: Compact year + goal ── */}
      <div style={{ textAlign: 'center', padding: '12px 0 4px' }}>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 4 }}>{currentYear}</div>
        <div style={{ fontSize: 'clamp(32px, 8vw, 48px)', fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-display)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
          <AnimatedCounter value={yearFinished} />
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>
          {yearFinished === 1 ? 'book read' : 'books read'}
        </div>

        {/* Annual reading goal */}
        {yearFinished > 0 && (
          <div style={{ marginTop: 16 }}>
            {/* Progress bar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, maxWidth: 260, margin: '0 auto' }}>
              <div style={{ flex: 1, height: 4, background: 'var(--fill-2)', borderRadius: 'var(--r-pill)', overflow: 'hidden' }}>
                <div style={{
                  height: '100%',
                  width: `${goalPct}%`,
                  background: goalPct >= 100 ? 'var(--green)' : 'linear-gradient(90deg, #c9a84c, #e8c96a)',
                  borderRadius: 'var(--r-pill)',
                  transition: 'width 0.4s ease',
                  boxShadow: goalPct >= 100 ? '0 0 8px rgba(0,229,160,0.5)' : '0 0 6px rgba(201,168,76,0.4)' }} />
              </div>
              <button type="button" onClick={() => { setGoalInput(String(goal)); setShowGoal(true); }} style={{ minHeight: 44, border: 0, background: 'none', cursor: 'pointer', fontSize: 11, color: goalPct >= 100 ? 'var(--green)' : 'var(--text2)', fontFamily: 'var(--font-ui)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                {goalPct >= 100 ? '✓ Goal!' : `${yearFinished}/${goal}`}
              </button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 6 }}>
              {goalPct >= 100 ? 'Reading goal achieved! 🎉' : `${goal - yearFinished} more to hit ${goal}`}
            </div>
          </div>
        )}

        {yearFinished === 0 && (
          <button type="button" onClick={() => { setGoalInput(String(goal)); setShowGoal(true); }} style={{ marginTop: 12, minHeight: 44, fontSize: 11, color: 'var(--text3)', background: 'none', border: 0, cursor: 'pointer' }}>
            Goal: read {goal} books this year
          </button>
        )}
      </div>

      {/* ── Currently reading ── */}
      {currentlyReading.length > 0 && (
        <div>
          <div className="section-title" style={{ marginBottom: 10 }}>Reading</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {currentlyReading.map((book) => (
              <div key={book.id} onClick={() => onBookClick(book)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--glass-stroke)', cursor: 'pointer' }}>
                <div style={{ fontSize: 22 }}>📖</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{book.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{book.author}</div>
                  {book.current_page != null && <>
                    <div style={{ fontSize: 11, color: 'var(--text2)' }}>p. {book.current_page}{book.pages ? ` / ${book.pages}` : ''}</div>
                    {book.pages && <div role="progressbar" aria-valuenow={book.current_page} aria-valuemax={book.pages} style={{ height: 3, marginTop: 3, background: 'var(--fill-2)', borderRadius: 'var(--r-pill)', overflow: 'hidden' }}><div style={{ width: `${Math.min(100, book.current_page / book.pages * 100)}%`, height: '100%', background: 'var(--gold)' }} /></div>}
                  </>}
                </div>
                {book.date_started && (
                  <span style={{ fontSize: 11, color: 'var(--text3)', flexShrink: 0 }}>
                    {new Date(book.date_started + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Finished books ── */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <span className="section-title" style={{ marginBottom: 0 }}>Finished</span>
          {finished.length > 5 && (
            <button
              onClick={() => onOpenLibrary('finished')}
              style={{ background: 'none', border: 'none', color: 'var(--gold)', cursor: 'pointer', fontSize: 11, fontFamily: 'var(--font-ui)' }}
            >
              See all →
            </button>
          )}
        </div>

        {finished.length === 0 && yearFinished === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px 16px', color: 'var(--text3)', fontSize: 12, border: '1px dashed rgba(201,168,76,0.2)', borderRadius: 'var(--r-md)', background: 'rgba(201,168,76,0.03)' }}>
            <div style={{ fontSize: 24, marginBottom: 6 }}>📚</div>
            <div style={{ marginBottom: 4 }}>No finished books yet</div>
            <div style={{ fontSize: 11, color: 'var(--text2)' }}>Tap <span style={{ color: 'var(--gold)' }}>+</span> to add your first book</div>
          </div>
        ) : finished.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text3)', fontSize: 12 }}>
            No recently finished books
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {finished.slice(0, 5).map((book) => (
              <div key={book.id} onClick={() => onBookClick(book)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderBottom: '1px solid var(--glass-stroke)', cursor: 'pointer' }}>
                <div style={{ fontSize: 20 }}>📕</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{book.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{book.author}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3, flexShrink: 0 }}>
                  {book.rating && (
                    <span style={{ fontSize: 11, color: 'var(--gold)' }}>{'★'.repeat(book.rating)}</span>
                  )}
                  {book.pages && (
                    <span style={{ fontSize: 11, color: 'var(--text3)' }}>{book.pages}p</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Goal dialog ── */}
      {showGoal && <ModalPortal><div className="modal-overlay" onClick={() => setShowGoal(false)}>
        <div className="modal-box" onClick={e => e.stopPropagation()} style={{ padding: 20, maxWidth: 320 }}>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--text)' }}>Yearly reading goal
            <input type="number" min={1} max={1000} value={goalInput} onChange={e => setGoalInput(e.target.value)} style={{ display: 'block', width: '100%', minHeight: 44, background: 'var(--fill-1)', color: 'var(--text)', border: '1px solid var(--glass-stroke)' }} />
          </label>
          {goalError && <p style={{ color: 'var(--red)', fontSize: 11 }}>{goalError}</p>}
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button type="button" className="btn-primary" style={{ flex: 1, minHeight: 44 }} onClick={async () => {
            const value = Number(goalInput);
            if (!Number.isInteger(value) || value < 1 || value > 1000) { setGoalError('Enter a whole number from 1 to 1000'); return; }
            try { await onSaveGoal(value); setGoalError(null); setShowGoal(false); }
            catch (error) { setGoalError(error instanceof Error ? error.message : 'Could not save goal'); }
          }}>Save goal</button>
          <button type="button" className="btn-ghost" style={{ minHeight: 44 }} onClick={() => setShowGoal(false)}>Cancel</button>
          </div>
        </div>
      </div></ModalPortal>}
    </div>
    </div>
  );
}
