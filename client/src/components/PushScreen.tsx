import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { pushOverlay } from '../lib/overlayHistory';
import ModalPortal from './ModalPortal';
import { HeaderButton } from './ScreenHeader';
import './PushScreen.css';

const dialogs: { node: HTMLElement; level: number }[] = [];

/** Shared by the two portal dialogs so Escape and Tab belong to the top layer. */
export function useDialogFocus(ref: RefObject<HTMLDivElement>, close: () => void, level: number) {
  const latestClose = useRef(close);
  latestClose.current = close;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const entry = { node, level };
    dialogs.push(entry);
    const top = () => [...dialogs].sort((a, b) => a.level - b.level)[dialogs.length - 1];
    node.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (top() !== entry) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); latestClose.current(); }
      if (event.key !== 'Tab') return;
      const targets = Array.from(node.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]')).filter(el => !el.closest('[hidden], [inert]'));
      // A toast sits above every dialog, so its Undo comes after the dialog's last control.
      const ring = [...targets, ...Array.from(document.querySelectorAll<HTMLElement>('.quiet-toasts button'))];
      const active = document.activeElement as HTMLElement;
      const edge = event.shiftKey ? targets[0] : targets[targets.length - 1];
      if (!ring.length) { event.preventDefault(); node.focus(); return; }
      // Between the dialog's own controls the browser moves focus.
      if (targets.length && active !== edge && node.contains(active) && !(event.shiftKey && active === node)) return;
      event.preventDefault();
      const at = ring.indexOf(active);
      ring[event.shiftKey ? (at > 0 ? at - 1 : ring.length - 1) : (at + 1) % ring.length].focus();
    };
    document.addEventListener('keydown', keydown);
    return () => {
      const at = dialogs.indexOf(entry);
      dialogs.splice(at, 1);
      document.removeEventListener('keydown', keydown);
      // A dialog opened after this one, like a form from a sheet's menu, already has the focus.
      if (at < dialogs.length) return;
      (opener?.isConnected ? opener : top()?.node)?.focus({ preventScroll: true });
    };
  }, [ref, level]);
}

const ActionsSlot = createContext<HTMLElement | null>(null);

/** Buttons for the bar of the screen this renders in; outside a PushScreen they render in place. */
export function PushScreenActions({ children }: { children: ReactNode }): JSX.Element {
  const slot = useContext(ActionsSlot);
  return <>{slot ? createPortal(children, slot) : children}</>;
}

interface Props { open: boolean; onClose: () => void; title?: string; label: string; actions?: ReactNode; children: ReactNode }

function OpenScreen({ onClose, title, label, actions, children }: Omit<Props, 'open'>) {
  const ref = useRef<HTMLDivElement>(null);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [leaving, setLeaving] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const close = useCallback(() => {
    if (timer.current) return;
    setLeaving(true);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    timer.current = setTimeout(() => latestClose.current(), reduced ? 0 : 280);
  }, []);
  useDialogFocus(ref, close, 210);
  useEffect(() => {
    const release = pushOverlay(() => { clearTimeout(timer.current); latestClose.current(); });
    return () => { clearTimeout(timer.current); release(); };
  }, []);
  return <ModalPortal><div ref={ref} className={`push-screen${leaving ? ' is-leaving' : ''}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
    <div className="push-screen__bar"><HeaderButton icon="back" label="Back" onClick={close}/><div ref={setSlot} className="push-screen__actions">{actions}</div></div>
    <div className="push-screen__body">{title && <h1>{title}</h1>}<ActionsSlot.Provider value={slot}>{children}</ActionsSlot.Provider></div>
  </div></ModalPortal>;
}

export default function PushScreen({ open, ...props }: Props): JSX.Element | null {
  return open ? <OpenScreen {...props}/> : null;
}
