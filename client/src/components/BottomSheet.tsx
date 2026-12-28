import { useCallback, useEffect, useRef, useState, type ReactNode, type PointerEvent } from 'react';
import ModalPortal from './ModalPortal';
import { useDialogFocus } from './PushScreen';
import './BottomSheet.css';

interface Props { open: boolean; onClose: () => void; title?: string; children: ReactNode }

function Sheet({ open, onClose, title, children, onExited }: Props & { onExited: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const latest = useRef({ onClose, onExited });
  latest.current = { onClose, onExited };
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const drag = useRef<{ y: number; time: number; delta: number } | null>(null);
  const moved = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [entering, setEntering] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const close = useCallback((notify = true) => {
    if (timer.current) return;
    setLeaving(true);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    timer.current = setTimeout(() => { if (notify) latest.current.onClose(); latest.current.onExited(); }, reduced ? 0 : 280);
  }, []);
  useDialogFocus(ref, close, 300);
  useEffect(() => {
    if (!open) close(false);
    else { clearTimeout(timer.current); timer.current = undefined; setLeaving(false); setOffset(0); }
  }, [open, close]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const start = (y: number) => { setEntering(false); moved.current = false; drag.current = { y, time: Date.now(), delta: 0 }; };
  const move = (y: number) => {
    if (!drag.current) return;
    drag.current.delta = Math.max(0, y - drag.current.y);
    if (drag.current.delta > 0) moved.current = true;
    setDragging(true); setOffset(drag.current.delta);
  };
  const end = (cancel = false) => {
    const gesture = drag.current;
    drag.current = null; setDragging(false);
    if (!cancel && gesture && (gesture.delta > 80 || gesture.delta / Math.max(1, Date.now() - gesture.time) > .5)) close();
    else setOffset(0);
  };
  // Native non-passive touch handling lets content scroll up normally, while a downward
  // gesture at its top belongs to the sheet instead of the browser's page scroll.
  const touchHandlers = useRef({ start, move, end }); touchHandlers.current = { start, move, end };
  useEffect(() => {
    const node = content.current;
    if (!node) return;
    let y: number | null = null;
    const begin = (e: TouchEvent) => { if (node.scrollTop <= 0 && e.touches.length === 1) y = e.touches[0].clientY; };
    const update = (e: TouchEvent) => {
      if (y === null) return;
      const next = e.touches[0].clientY;
      if (next < y && !drag.current) { y = null; return; }
      if (next > y || drag.current) {
        if (!drag.current) touchHandlers.current.start(y);
        e.preventDefault(); touchHandlers.current.move(next);
      }
    };
    const finish = () => { if (y !== null) touchHandlers.current.end(); y = null; };
    const cancel = () => { touchHandlers.current.end(true); y = null; };
    node.addEventListener('touchstart', begin, { passive: true }); node.addEventListener('touchmove', update, { passive: false });
    node.addEventListener('touchend', finish); node.addEventListener('touchcancel', cancel);
    return () => { node.removeEventListener('touchstart', begin); node.removeEventListener('touchmove', update); node.removeEventListener('touchend', finish); node.removeEventListener('touchcancel', cancel); };
  }, []);
  // Text-only content still has to scroll from the keyboard.
  useEffect(() => {
    const node = content.current;
    if (node && !node.querySelector('button, input, select, textarea, a[href]')) node.tabIndex = 0;
  }, [children]);
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const handle = !!target.closest('.bottom-sheet__handle');
    if (event.button !== 0 || (!handle && ((content.current?.scrollTop ?? 0) > 0 || event.pointerType === 'touch' || target.closest('button, input, textarea, select, a')))) return;
    start(event.clientY);
  };
  return <ModalPortal><div className={`bottom-sheet-layer${leaving ? ' is-leaving' : ''}`}>
    <button className="bottom-sheet__backdrop" aria-label="Close sheet" tabIndex={-1} onClick={() => close()} />
    <div ref={ref} className={`bottom-sheet${dragging ? ' is-dragging' : ''}${entering ? ' is-entering' : ''}`} onAnimationEnd={event => { if (event.target === event.currentTarget) setEntering(false); }} role="dialog" aria-modal="true" aria-label={title ?? 'Options'} tabIndex={-1}
      style={{ '--sheet-offset': `${offset}px` } as React.CSSProperties}
      onPointerDown={pointerDown} onPointerMove={event => {
        if (!drag.current) return;
        if (event.clientY > drag.current.y || drag.current.delta > 0) {
          try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* Pointer may already be cancelled. */ }
          move(event.clientY);
        }
      }} onPointerUp={() => end()} onPointerCancel={() => end(true)}>
      <button type="button" className="bottom-sheet__handle" aria-label="Drag to close" onClick={() => { if (!moved.current) close(); moved.current = false; }}><span /></button>
      {title && <h2 className="bottom-sheet__title">{title}</h2>}
      <div ref={content} className="bottom-sheet__content">{children}</div>
    </div>
  </div></ModalPortal>;
}

export default function BottomSheet(props: Props): JSX.Element | null {
  const [present, setPresent] = useState(props.open);
  useEffect(() => { if (props.open) setPresent(true); }, [props.open]);
  return present ? <Sheet {...props} onExited={() => setPresent(false)} /> : null;
}
