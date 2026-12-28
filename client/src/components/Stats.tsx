import { useState, lazy, Suspense } from 'react';
import { readsOf } from '../lib/bookFields';
import type { Book, Stats as StatsData } from '../types';
import StatDetail, { type StatKey } from './StatDetail';
import AnimatedCounter from './AnimatedCounter';
import ModalPortal from './ModalPortal';
import ScreenHeader, { HeaderButton } from './ScreenHeader';

const Charts = lazy(() => import('./Charts'));
const Achievements = lazy(() => import('./Achievements'));
const ReadingTimeline = lazy(() => import('./ReadingTimeline'));

interface Props {
  stats: StatsData | null;
  books: Book[];
  readingGoal: number;
  onBookClick: (book: Book) => void;
  onOpenYearReview: (year: number) => void;
  onOpenAccount: () => void;
  onAddBook: () => void;
}

export default function Stats({ stats, books, onOpenYearReview, onOpenAccount, onAddBook }: Props) {
  const [selectedStat, setSelectedStat] = useState<StatKey | null>(null);
  const [showCharts, setShowCharts] = useState(false);
  const currentYear = new Date().getFullYear();
  // Latest year (this one or a past one) with at least one finished read.
  const reviewYear = books.flatMap(b => readsOf(b).map(r => Number(r.date_finished.slice(0, 4))))
    .filter(y => y <= currentYear).sort((a, b) => b - a)[0] ?? null;

  return (
    <div>
    <ScreenHeader title="Stats" actions={<HeaderButton icon="user" label="Account" onClick={onOpenAccount} />} />
    {books.length === 0 ? (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '24px 0' }}>
        <p style={{ color: 'var(--text2)' }}>Your stats appear once you add a book.</p>
        <button type="button" className="btn-primary" onClick={onAddBook}>Add your first book</button>
      </div>
    ) : (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>

      {reviewYear !== null && (
        <button type="button" className="glass-card" onClick={event => { event.currentTarget.focus(); onOpenYearReview(reviewYear); }} style={{ minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', color: 'var(--text)', fontFamily: 'var(--font-ui)', fontSize: 15, fontWeight: 600, textAlign: 'left' }}>
          <span>Your {reviewYear} in books</span>
          <span aria-hidden="true">→</span>
        </button>
      )}

      {/* ── Quick stats row ── */}
      {stats && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 0, border: '1px solid var(--glass-stroke)', borderRadius: 'var(--r-md)', overflow: 'hidden', background: 'var(--glass-1)', boxShadow: 'var(--glass-highlight)' }}>
          {[
            { label: 'Total pages', value: stats.total_pages, display: stats.total_pages.toLocaleString(), stat: 'pages' as StatKey },
            { label: 'Avg rating', value: stats.global_avg_rating ?? 0, display: stats.global_avg_rating ? `★ ${stats.global_avg_rating.toFixed(1)}` : '—', stat: 'rating' as StatKey },
            { label: 'Avg pace', value: stats.avg_days_to_finish ?? 0, display: stats.avg_days_to_finish ? `${stats.avg_days_to_finish} pg/d` : '—', stat: 'pace' as StatKey },
            { label: 'Streak', value: stats.current_streak ?? 0, display: `${stats.current_streak ?? 0}mo`, stat: 'streak' as StatKey },
          ].map((item, i) => (
            <button
              key={item.label}
              onClick={() => setSelectedStat(item.stat)}
              style={{
                flex: 1,
                background: 'none',
                border: 'none',
                borderRight: i < 3 ? '1px solid var(--glass-stroke)' : 'none',
                padding: '10px 8px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                transition: 'background 0.15s' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(201,168,76,0.06)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'none')}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', fontFamily: 'var(--font-ui)', fontVariantNumeric: 'tabular-nums' }}>
                {item.label === 'Avg rating'
                  ? item.display
                  : <AnimatedCounter
                      value={item.value}
                      formatter={(n) => {
                        if (item.label === 'Streak') return `${n}mo`;
                        if (item.label === 'Avg pace') return n > 0 ? `${n} pg/d` : '—';
                        return n.toLocaleString();
                      }}
                    />
                }
              </span>
              <span style={{ fontSize: 12, color: 'var(--text3)', fontWeight: 500, lineHeight: 1.2 }}>{item.label}</span>
            </button>
          ))}
        </div>
      )}
      {stats && <button type="button" className="btn-ghost" onClick={() => setShowCharts(true)} style={{ alignSelf: 'center', minHeight: 44, color: 'var(--gold)', fontSize: 11 }}>View charts →</button>}

      {/* ── Next achievements (top 2 closest) ── */}
      {stats && stats.achievements.length > 0 && (() => {
        const locked = stats.achievements.filter(a => !a.unlocked).sort((a, b) => {
          const pctA = a.target > 0 ? a.progress / a.target : 0;
          const pctB = b.target > 0 ? b.progress / b.target : 0;
          return pctB - pctA;
        });
        const top = locked.slice(0, 2);
        if (top.length === 0) return null;
        return (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span className="section-title" style={{ marginBottom: 0 }}>Next up</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {top.map(a => {
                const pct = a.target > 0 ? Math.min(a.progress / a.target, 1) : 0;
                return (
                  <div
                    key={a.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 'var(--r-md)',
                      background: 'var(--glass-1)',
                      border: '1px solid var(--glass-stroke)',
                      boxShadow: 'var(--glass-highlight)' }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <span style={{ fontSize: 11, color: 'var(--text)', fontWeight: 600 }}>{a.name}</span>
                        <span style={{ fontSize: 11, color: 'var(--text3)', fontFamily: 'var(--font-ui)' }}>
                          {a.progress}/{a.target}
                        </span>
                      </div>
                      <div style={{ height: 4, background: 'rgba(201,168,76,0.15)', borderRadius: 'var(--r-pill)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${pct * 100}%`, background: 'linear-gradient(90deg, #c9a84c, #e8c96a)', borderRadius: 'var(--r-pill)', boxShadow: '0 0 6px rgba(201,168,76,0.3)' }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {stats && (
        <Suspense fallback={<p style={{ color: 'var(--text2)' }}>Loading...</p>}>
          <Achievements stats={stats} />
        </Suspense>
      )}
      <Suspense fallback={null}><ReadingTimeline books={books} /></Suspense>

      {selectedStat && (
        <StatDetail
          stat={selectedStat}
          books={books}
          onClose={() => setSelectedStat(null)}
        />
      )}

      {/* ── Charts Modal ── */}
      {showCharts && stats && (
        <ModalPortal><div className="modal-overlay" onClick={() => setShowCharts(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: 500 }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--glass-stroke)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontFamily: 'var(--font-display)', fontSize: 14, color: 'var(--text)' }}>Analytics</span>
              <button type="button" className="btn-ghost" onClick={() => setShowCharts(false)} aria-label="Close" style={{ minWidth: 44, minHeight: 44, color: 'var(--text2)', fontSize: 20, lineHeight: 1 }}>×</button>
            </div>
            <div style={{ padding: 16 }}>
              <Suspense fallback={<div style={{ textAlign: 'center', padding: 24, color: 'var(--text2)', fontSize: 11 }}>Loading charts...</div>}>
                <Charts stats={stats} books={books} />
              </Suspense>
            </div>
          </div>
        </div></ModalPortal>
      )}
    </div>
    )}
    </div>
  );
}
