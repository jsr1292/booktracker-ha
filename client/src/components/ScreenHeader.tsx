import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconName } from './Icon';
import SyncStatus from './SyncStatus';
import './ScreenHeader.css';

export function HeaderButton({ icon, label, onClick, dot }: { icon: IconName; label: string; onClick: () => void; dot?: boolean }): JSX.Element {
  return <button type="button" className="header-button" aria-label={label} onClick={onClick}><Icon name={icon} size={21}/>{dot && <span className="header-button__dot" />}</button>;
}

export default function ScreenHeader({ title, actions }: { title: string; actions?: ReactNode }): JSX.Element {
  const heading = useRef<HTMLHeadingElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !heading.current) return;
    const observer = new IntersectionObserver(([entry]) => setScrolled(entry.intersectionRatio < .6), {
      rootMargin: `-${Math.max(0, (bar.current?.getBoundingClientRect().height ?? 52) - 52)}px 0px 0px 0px`, threshold: .6, // the bar turns solid just before content slides under its buttons
    });
    observer.observe(heading.current);
    return () => observer.disconnect();
  }, []);
  return <>
    <div ref={bar} className={`screen-header__bar${scrolled ? ' is-scrolled' : ''}`}>
      <span className="screen-header__compact" aria-hidden="true">{title}</span>
      <div className="screen-header__actions"><SyncStatus />{actions}</div>
    </div>
    <h1 className="screen-header__title" ref={heading}>{title}</h1>
  </>;
}
