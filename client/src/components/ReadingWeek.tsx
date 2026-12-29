import { useState } from 'react';
import { dayStreak, longestStreak, weekOf } from '../lib/readingLog';
import BottomSheet from './BottomSheet';
import './ReadingWeek.css';

interface WeekProps { days: Map<string, number>; today: string }
interface SheetProps extends WeekProps { open: boolean; onClose: () => void }

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const pageCount = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'page' : 'pages'}`;
const dayCount = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const numberOf = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const dayAt = (number: number) => new Date(number * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (day: string) => numberOf(day) - ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7);

export default function ReadingWeek({ days, today }: WeekProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const week = weekOf(days, today);
  const currentDay = numberOf(today) - mondayOf(today);
  const total = week.reduce((sum, value, index) => sum + (index <= currentDay ? value : 0), 0);
  const streak = dayStreak(days, today);
  const max = Math.max(...week);
  return <section className="rw-week">
    <h2>This week</h2>
    <p className="st-readout" aria-live="polite">{picked !== null
      ? `${DAY_NAMES[picked]} · ${pageCount(week[picked])}`
      : days.size === 0 ? 'Move the page slider as you read, and your week shows up here.'
        : `${pageCount(total)}${streak >= 2 ? ` · ${dayCount(streak)} in a row` : ''}`}</p>
    {days.size > 0 && <div className="rw-bars">
      {week.map((value, index) => {
        const letter = <span className="rw-bars__letter" aria-hidden="true">{DAY_LETTERS[index]}</span>;
        if (index > currentDay) return <div key={index} className="rw-bars__day is-future"><span className="rw-bars__area" />{letter}</div>;
        return <button key={index} type="button" className={`rw-bars__day${picked === index ? ' is-picked' : ''}`}
          aria-label={`${DAY_NAMES[index]}, ${pageCount(value)}`} aria-pressed={picked === index}
          onClick={() => setPicked(picked === index ? null : index)}>
          <span className="rw-bars__area">{value > 0 && <span className="rw-bars__bar" style={{ height: `${value / max * 100}%` }} />}</span>
          {letter}
        </button>;
      })}
    </div>}
  </section>;
}

/** "21 – 27 December". */
function rangeLabel(monday: number) {
  const [first, last] = [monday, monday + 6].map(n => new Date(n * 86_400_000));
  const sameMonth = first.getUTCMonth() === last.getUTCMonth();
  const label = (date: Date, month?: 'long') => date.toLocaleDateString('en-GB', { day: 'numeric', month, timeZone: 'UTC' });
  return `${label(first, sameMonth ? undefined : 'long')} – ${label(last, 'long')}`;
}

export function ReadingDaysSheet({ open, onClose, days, today }: SheetProps) {
  const currentMonday = mondayOf(today);
  const weeks = Array.from({ length: 12 }, (_, index) => currentMonday - (11 - index) * 7);
  const firstDay = dayAt(weeks[0]);
  const visible = [...days].filter(([day]) => day >= firstDay && day <= today);
  const max = Math.max(1, ...visible.map(([, pages]) => pages));
  const total = visible.reduce((sum, [, pages]) => sum + pages, 0);
  const began = [...days.keys()].sort()[0];
  return <BottomSheet open={open} onClose={onClose} title="Reading days">
    <div className="rw-detail">
      <div className="rw-grid" role="img" aria-label={`Reading over the last 12 weeks: ${pageCount(total)} on ${visible.filter(([, pages]) => pages > 0).length} days`}>
        {weeks.flatMap(monday => Array.from({ length: 7 }, (_, index) => {
          const date = dayAt(monday + index);
          const pages = days.get(date) ?? 0;
          const level = pages > 0 ? Math.max(1, Math.min(4, Math.ceil(pages / max * 4))) : 0;
          return <span key={date} aria-hidden="true" className={`rw-grid__day rw-grid__day--${level}${date === today ? ' is-today' : ''}${date > today ? ' is-future' : ''}`} />;
        }))}
      </div>
      {began === undefined ? <p className="rw-detail__longest">Move the page slider as you read, and your days show up here.</p> : <>
        <p className="rw-detail__longest">Longest streak: {dayCount(longestStreak(days))}</p>
        <ul className="rw-detail__weeks" aria-label="Weeks">
          {weeks.filter(monday => dayAt(monday + 6) >= began).reverse().map(monday => <li key={monday}>
            <span>{rangeLabel(monday)}</span>
            <span>{pageCount(Array.from({ length: 7 }, (_, index) => days.get(dayAt(monday + index)) ?? 0).reduce((a, b) => a + b, 0))}</span>
          </li>)}
        </ul>
      </>}
    </div>
  </BottomSheet>;
}
