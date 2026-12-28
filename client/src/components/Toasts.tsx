import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import './Toasts.css';

export interface ToastItem { id: string; message: string; tone?: 'neutral'|'error'; action?: { label: string; onClick: () => void }; duration?: number }

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: string) => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const remaining = useRef(item.duration ?? 5000);
  const dismiss = useRef(onDismiss); dismiss.current = onDismiss;
  useEffect(() => { remaining.current = item.duration ?? 5000; }, [item.duration, item.message]);
  useEffect(() => {
    if (paused || item.duration === 0) return;
    const start = Date.now();
    const timer = setTimeout(() => dismiss.current(item.id), Math.max(0, remaining.current));
    return () => { clearTimeout(timer); remaining.current -= Date.now() - start; };
  }, [paused, item.id, item.duration, item.message]);
  return <div className={`quiet-toast${item.tone === 'error' ? ' quiet-toast--error' : ''}`} role={item.tone === 'error' ? 'alert' : 'status'}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    <span className="quiet-toast__message">{item.message}</span>
    {item.action && <button type="button" className="quiet-toast__action" onClick={item.action.onClick}>{item.action.label}</button>}
    <button type="button" className="quiet-toast__close" aria-label="Dismiss notification" onClick={() => onDismiss(item.id)}><Icon name="close" size={18}/></button>
  </div>;
}

export default function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: string) => void }): JSX.Element | null {
  if (!items.length) return null;
  return createPortal(<div className="quiet-toasts">{items.map(item => <Toast key={item.id} item={item} onDismiss={onDismiss}/>)}</div>, document.body);
}
