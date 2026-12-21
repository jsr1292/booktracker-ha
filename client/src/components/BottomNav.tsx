import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { haptic } from '../lib/haptics';
import { clamp, magnifyScale, nearestIndex, projectRelease, rubberband, settled, springStep, velocityFrom } from '../lib/tabLens';
import './BottomNav.css';

type Page = 'dashboard' | 'books' | 'recommendations' | 'achievements' | 'timeline';

const NAV: { id: Page; icon: JSX.Element; label: string }[] = [
  {
    id: 'dashboard',
    label: 'Home',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
        <path d="M3 12l9-9 9 9M5 10v10a1 1 0 001 1h3a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1h3a1 1 0 001-1V10" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
  },
  {
    id: 'books',
    label: 'Library',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
        <path d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.246 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
  },
  {
    id: 'recommendations',
    label: 'Discover',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
        <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
  },
  {
    id: 'achievements',
    label: 'Awards',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
        <path d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
  },
  {
    id: 'timeline',
    label: 'Timeline',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
        <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    ),
  },
];

interface Props {
  currentPage: Page;
  onNavigate: (page: Page) => void;
}

const SWELL = 1.18;
const SLOP = 8;
const CANCEL_Y = 60;

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function BottomNav({ currentPage, onNavigate }: Props) {
  const activeIdx = NAV.findIndex((n) => n.id === currentPage);
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(false);
  const [hot, setHot] = useState(-1);
  const [fade, setFade] = useState(false);

  const barRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const tabEls = useRef<(HTMLButtonElement | null)[]>([]);

  // Mutable gesture/animation state (no re-render per frame)
  const s = useRef({
    centers: [] as number[], tabW: 0,
    x: 0, vx: 0, sc: 1, vs: 0, tx: 0, tsc: 1,
    xResp: 0.3, xDamp: 0.8, sResp: 0.3,
    raf: 0, last: 0,
    pid: null as number | null, gesturing: false, dragged: false,
    startX: 0, startY: 0, grabOffset: 0,
    history: [] as { t: number; x: number }[],
    suppressClick: false, suppressTimer: 0,
    hot: -1, shown: false,
    activeIdx, currentPage, onNavigate,
  });
  // keep latest props visible to the long-lived handlers
  s.current.activeIdx = activeIdx;
  s.current.currentPage = currentPage;
  s.current.onNavigate = onNavigate;

  const setShownBoth = useCallback((v: boolean) => { s.current.shown = v; setShown(v); }, []);

  const measure = useCallback(() => {
    const st = s.current;
    const els = tabEls.current;
    st.tabW = els[0]?.offsetWidth ?? 0;
    st.centers = els.map((el) => (el ? el.offsetLeft + el.offsetWidth / 2 : 0));
    if (lensRef.current) lensRef.current.style.width = `${st.tabW}px`;
  }, []);

  const apply = useCallback(() => {
    const st = s.current;
    const lens = lensRef.current;
    if (!lens) return;
    const p = clamp((st.sc - 1) / (SWELL - 1), 0, 1);
    lens.style.transform = `translate3d(${st.x - st.tabW / 2}px,0,0) scale(${st.sc})`;
    lens.style.setProperty('--p', String(p));
    tabEls.current.forEach((el, i) => {
      if (el) el.style.setProperty('--s', String(magnifyScale(st.x - st.centers[i], st.tabW, 1 + 0.12 * p)));
    });
    const h = st.centers.length ? nearestIndex(st.x, st.centers) : -1;
    if (h !== st.hot) { st.hot = h; setHot(h); }
  }, []);

  const tick = useCallback((now: number) => {
    const st = s.current;
    const dt = clamp((now - st.last) / 1000, 0, 1 / 30);
    st.last = now;
    const a = springStep({ x: st.x, v: st.vx }, st.tx, dt, st.xResp, st.xDamp);
    const b = springStep({ x: st.sc, v: st.vs }, st.tsc, dt, st.sResp, 1);
    st.x = a.x; st.vx = a.v; st.sc = b.x; st.vs = b.v;
    apply();
    if (!st.gesturing && settled(a, st.tx) && settled(b, st.tsc, 0.001)) {
      st.x = st.tx; st.sc = st.tsc; st.vx = st.vs = 0;
      apply();
      st.raf = 0;
      return;
    }
    st.raf = requestAnimationFrame(tick);
  }, [apply]);

  const run = useCallback(() => {
    const st = s.current;
    if (reduced()) {
      st.x = st.tx; st.sc = 1; st.vx = st.vs = 0;
      apply();
      return;
    }
    if (!st.raf) {
      st.last = performance.now();
      st.raf = requestAnimationFrame(tick);
    }
  }, [apply, tick]);

  const goTo = useCallback((i: number) => {
    const st = s.current;
    if (i < 0) { setShownBoth(false); return; }
    setShownBoth(true);
    st.xResp = 0.3; st.xDamp = 0.8; st.sResp = 0.3; st.tsc = 1;
    if (st.tx !== st.centers[i] && reduced()) {
      setFade(false);
      requestAnimationFrame(() => setFade(true));
    }
    st.tx = st.centers[i];
    run();
  }, [run, setShownBoth]);

  // First measure before paint; resize re-measure
  useLayoutEffect(() => {
    const st = s.current;
    measure();
    if (st.activeIdx >= 0) {
      st.x = st.tx = st.centers[st.activeIdx];
      setShownBoth(true);
    }
    apply();
    setReady(true);
    const onResize = () => {
      if (st.gesturing) return;
      measure();
      if (st.activeIdx >= 0) st.x = st.tx = st.centers[st.activeIdx];
      apply();
    };
    const abandon = () => {
      if (!st.gesturing) return;
      const bar = barRef.current;
      if (st.pid !== null && bar?.hasPointerCapture(st.pid)) bar.releasePointerCapture(st.pid);
      st.pid = null;
      st.gesturing = false;
      measure();
      goTo(st.activeIdx);
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') abandon(); };
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', abandon);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', abandon);
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(st.raf);
      st.raf = 0;
      clearTimeout(st.suppressTimer);
    };
  }, [measure, apply, setShownBoth, goTo]);

  // Page changed by other means ("See all" links, etc.): the lens follows
  useEffect(() => {
    if (!ready) return;
    if (!s.current.gesturing) goTo(activeIdx);
  }, [activeIdx, ready, goTo]);

  const localX = (e: React.PointerEvent) => {
    const bar = barRef.current!;
    return e.clientX - bar.getBoundingClientRect().left - bar.clientLeft;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const bar = barRef.current;
    const st = s.current;
    if (!bar || !e.isPrimary || (e.pointerType === 'mouse' && (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey))) return;
    if (st.pid !== null && bar.hasPointerCapture(st.pid)) bar.releasePointerCapture(st.pid);
    measure();
    if (!st.centers.length) return;
    st.pid = e.pointerId;
    bar.setPointerCapture(e.pointerId);
    st.gesturing = true;
    st.dragged = false;
    st.startX = e.clientX;
    st.startY = e.clientY;
    const fx = localX(e);
    st.history = [{ t: e.timeStamp, x: fx }];
    const onLens = st.shown && Math.abs(fx - st.x) <= st.tabW / 2;
    st.grabOffset = onLens ? fx - st.x : 0;
    if (!st.shown) {
      st.x = st.tx = st.centers[nearestIndex(fx, st.centers)];
      st.vx = 0;
      setShownBoth(true);
    }
    apply();
    if (!reduced()) {
      st.tsc = SWELL; st.sResp = 0.25; st.xResp = 0.15; st.xDamp = 1;
      st.tx = onLens ? st.x : st.centers[nearestIndex(fx, st.centers)];
      run();
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const st = s.current;
    if (e.pointerId !== st.pid) return;
    const fx = localX(e);
    st.history.push({ t: e.timeStamp, x: fx });
    if (st.history.length > 24) st.history.shift();
    if (!st.dragged && Math.hypot(e.clientX - st.startX, e.clientY - st.startY) >= SLOP) st.dragged = true;
    if (!st.dragged || reduced()) return;
    st.xResp = 0.05; st.xDamp = 1;
    st.tx = rubberband(fx - st.grabOffset, st.centers[0], st.centers[st.centers.length - 1]);
    run();
  };

  const finish = (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const st = s.current;
    if (e.pointerId !== st.pid) return;
    const bar = barRef.current;
    measure();
    const fx = localX(e);
    const off = Math.abs(e.clientY - st.startY) > CANCEL_Y;
    st.pid = null;
    st.gesturing = false;
    st.suppressClick = true;
    clearTimeout(st.suppressTimer);
    st.suppressTimer = window.setTimeout(() => { st.suppressClick = false; }, 100);
    if (bar?.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId);
    const lo = st.centers[0];
    const hi = st.centers[st.centers.length - 1];
    let idx: number;
    if (cancelled || off) {
      idx = st.activeIdx;
    } else if (!st.dragged || reduced()) {
      idx = nearestIndex(fx, st.centers);
    } else {
      const v = velocityFrom(st.history, e.timeStamp);
      idx = nearestIndex(projectRelease(clamp(fx - st.grabOffset, lo, hi), v), st.centers);
      st.vx = v;
    }
    if (idx < 0) {
      st.tsc = 1; st.sResp = 0.3;
      setShownBoth(false);
      run();
      return;
    }
    goTo(idx);
    if (!cancelled && !off && st.activeIdx !== idx) {
      if (st.dragged) haptic(10); // the lens snapping home after a drag; plain taps stay silent
      st.onNavigate(NAV[idx].id);
    }
  };

  return (
    <nav
      className="bottom-nav"
      aria-label="Main navigation"
      ref={barRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e, true)}
    >
      <div className={`nav-lens${shown ? ' shown' : ''}${fade ? ' fade' : ''}`} ref={lensRef} aria-hidden="true">
        <span className="nav-lens-bubble" />
      </div>
      {NAV.map(({ id, icon, label }, i) => {
        const active = currentPage === id;
        return (
          <button
            key={id}
            ref={(el) => { tabEls.current[i] = el; }}
            draggable={false}
            onClick={(e) => {
              // The gesture already navigated on pointerup. Keyboard activation (detail 0) is left alone.
              // The click still bubbles, so document listeners (e.g. the tools menu closer) see the tap.
              if (s.current.suppressClick && e.detail !== 0) return;
              if (id !== currentPage) onNavigate(id);
            }}
            className={`nav-tab${!ready && active ? ' active fallback' : ''}${ready && shown && hot === i ? ' hot' : ''}`}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
          >
            {icon}
            <span className="nav-tab-label" aria-hidden="true">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
