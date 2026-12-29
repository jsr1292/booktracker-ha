import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Book } from '../types';
import { pageAt } from '../lib/pageScrub';
import './PageProgress.css';

interface Props {
  book: Book;
  onSave: (page: number | null) => Promise<void>;
  onFinish?: () => Promise<void>;
  /** Offer "Mark as finished" before the last page too, as a quiet button. */
  finishAnytime?: boolean;
  /** Shown right under the slider. */
  children?: ReactNode;
}

function Progress({ book, onSave, onFinish, finishAnytime, children }: Props) {
  const max = book.pages && book.pages > 0 ? book.pages : null;
  const [page, setPage] = useState(book.current_page ?? null);
  const shown = useRef(page);
  const [editing, setEditing] = useState(false);
  const isEditing = useRef(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; page: number | null; width: number; active: boolean } | null>(null);
  const keyboard = useRef<{ before: number | null; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const mounted = useRef(true);
  const show = (next: number | null) => { shown.current = next; setPage(next); };
  useEffect(() => { show(book.current_page ?? null); }, [book.current_page]);

  const save = async (next: number | null, before: number | null) => {
    if (saving.current || next === before) return;
    saving.current = true; setBusy(true); setError(''); show(next);
    try { await onSave(next); }
    catch (reason) {
      if (mounted.current) { show(before); setError(reason instanceof Error ? reason.message : 'Could not save your page. Try again.'); }
    } finally { saving.current = false; if (mounted.current) setBusy(false); }
  };
  const flushKeys = () => {
    const pending = keyboard.current;
    if (!pending) return;
    clearTimeout(pending.timer); keyboard.current = null;
    void save(shown.current === 0 ? null : shown.current, pending.before);
  };
  // Leaving the screen inside the keyboard delay still saves.
  const flushOnLeave = useRef(flushKeys); flushOnLeave.current = flushKeys;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; flushOnLeave.current(); }; }, []);
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!max || saving.current) return;
    const current = shown.current ?? 0;
    const values: Record<string, number> = { ArrowRight: current + 1, ArrowUp: current + 1, ArrowLeft: current - 1, ArrowDown: current - 1, PageUp: current + 10, PageDown: current - 10, Home: 0, End: max };
    if (!(event.key in values)) return;
    event.preventDefault();
    if (!keyboard.current) keyboard.current = { before: shown.current };
    clearTimeout(keyboard.current.timer);
    show(Math.max(0, Math.min(max, values[event.key])));
    keyboard.current.timer = setTimeout(flushKeys, 600);
  };
  const saveTyped = () => {
    if (!isEditing.current) return;
    if (!typed.trim()) { isEditing.current = false; setEditing(false); setError(''); return; } // left empty: nothing to change
    const next = Number(typed);
    if (!Number.isInteger(next) || next < 1 || (max !== null && next > max)) {
      setError(max ? `Enter a page from 1 to ${max}` : 'Enter a positive whole page number'); return;
    }
    isEditing.current = false; setEditing(false); void save(next, shown.current);
  };
  const atEnd = !!max && (page ?? 0) >= max;
  const number = page === null || page === 0 ? '–' : String(page);
  const description = `Page ${number}${max ? ` of ${max}` : ''}`;
  return <div className="page-progress" aria-busy={busy}>
    <div className="page-progress__number-row">
      {editing ? <input className="page-progress__input" type="number" inputMode="numeric" min={1} max={max ?? undefined} step={1} aria-label="Current page" autoFocus value={typed}
        onChange={event => setTyped(event.target.value)} onBlur={saveTyped} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); saveTyped(); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); isEditing.current = false; setEditing(false); setError(''); }
        }}/>
        : <button type="button" className="page-progress__number" disabled={busy} aria-label={`${description}, edit`} onClick={() => {
          flushKeys(); if (saving.current) return;
          setTyped(shown.current == null ? '' : String(shown.current)); setError(''); isEditing.current = true; setEditing(true);
        }}>{number}</button>}
      {max && <span className="page-progress__total">of {max}</span>}
    </div>
    {max && <div className="page-progress__slider" role="slider" tabIndex={0} aria-label="Reading progress" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(max, page ?? 0)} aria-valuetext={description} aria-disabled={busy}
      onKeyDown={keyDown} onBlur={flushKeys}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current || saving.current || isEditing.current) return;
        flushKeys(); if (saving.current) return;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, page: shown.current, width: track.current?.getBoundingClientRect().width ?? 0, active: false };
      }}
      onPointerMove={event => {
        const gesture = drag.current;
        if (!gesture || event.pointerId !== gesture.id) return;
        const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
        if (!gesture.active) {
          if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) >= 6) { drag.current = null; return; }
          if (Math.abs(dx) < 6) return;
          gesture.active = true;
          try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* The browser may have cancelled the pointer. */ }
        }
        show(pageAt(gesture.page ?? 0, dx, gesture.width, max));
      }}
      onPointerUp={event => {
        const gesture = drag.current;
        if (!gesture || event.pointerId !== gesture.id) return;
        drag.current = null;
        if (gesture.active) void save(shown.current === 0 ? null : shown.current, gesture.page);
      }}
      onPointerCancel={() => { if (drag.current) show(drag.current.page); drag.current = null; }}
      onLostPointerCapture={event => {
        // A touch starts out owned by the thumb or track under it. Those losing it to the slider is no cancel.
        if (event.target !== event.currentTarget) return;
        if (drag.current) show(drag.current.page); drag.current = null;
      }}>
      <div ref={track} className="page-progress__track">
        <span className="page-progress__fill" style={{ width: `${Math.min(100, Math.max(0, (page ?? 0) / max * 100))}%` }}/>
        <span className="page-progress__thumb" style={{ left: `${Math.min(100, Math.max(0, (page ?? 0) / max * 100))}%` }}/>
      </div>
    </div>}
    {children}
    {error && <p className="page-progress__error" role="alert">{error}</p>}
    {onFinish && (atEnd || finishAnytime) && <button type="button" className={`${atEnd ? 'btn-primary' : 'btn-quiet'} page-progress__finish`} disabled={busy} onClick={async () => {
      if (saving.current) return;
      saving.current = true; setBusy(true); setError('');
      try { await onFinish(); } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not finish this book. Try again.'); }
      finally { saving.current = false; if (mounted.current) setBusy(false); }
    }}>Mark as finished</button>}
  </div>;
}

export default function PageProgress(props: Props): JSX.Element {
  return <Progress key={props.book.id ?? props.book.title} {...props}/>;
}
