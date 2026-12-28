export type IconName = 'home'|'library'|'discover'|'stats'|'plus'|'user'|'filter'|'more'|'back'|'chevron'|'search'|'scan'|'close'|'check'|'offline'|'star'|'grid'|'list';

const search = <><circle cx="11" cy="11" r="6.2"/><path d="m15.7 15.7 4 4"/></>;
const icons: Record<IconName, JSX.Element> = {
  home: <path d="M4 11.2 12 4.5l8 6.7V19a1 1 0 0 1-1 1h-4.2v-5.4H9.2V20H5a1 1 0 0 1-1-1z"/>,
  library: <path d="M5 4.5v15M9.5 4.5v15M13.6 5.6l4.6 13.7"/>,
  discover: search, search,
  stats: <path d="M5.5 19.5v-6M12 19.5v-14M18.5 19.5v-9.5"/>,
  plus: <path d="M12 5.5v13M5.5 12h13"/>,
  user: <><circle cx="12" cy="8.6" r="3.6"/><path d="M5 19.4c.9-3.5 3.6-5.2 7-5.2s6.1 1.7 7 5.2"/></>,
  filter: <path d="M5 8h14M7.8 12.5h8.4M10.4 17h3.2"/>,
  more: <><circle cx="6" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18" cy="12" r=".9"/></>,
  back: <path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>,
  chevron: <path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>,
  scan: <path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M8 8v8m4-8v8m4-8v8"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  check: <path d="m5 12 4.5 4.5L19 7"/>,
  offline: <><path d="m4 4 16 16M3 9a15 15 0 0 1 3-2m4-1a15 15 0 0 1 11 3M6 13a10 10 0 0 1 4-2m5 .5 3 1.5M9 17a5 5 0 0 1 6 0"/><circle cx="12" cy="20" r=".5"/></>,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>,
  grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.1M4 12h.1M4 18h.1"/>,
};

export default function Icon({ name, size = 24 }: { name: IconName; size?: number }): JSX.Element {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{icons[name]}</svg>;
}
