import type { Book } from '../types';
import { finishEstimate, type LogEntry } from '../lib/readingLog';
import { localDateISO } from '../lib/utils';

interface Props { book: Book; log: LogEntry[]; today?: string; className?: string }

export default function FinishEstimate({ book, log, today = localDateISO(), className }: Props) {
  const estimate = finishEstimate(book, log, today);
  if (!estimate) return null;
  const date = new Date(`${estimate.date}T12:00:00`);
  const tomorrow = new Date(`${today}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  // Never more than a year away, so the date needs no year.
  const finish = date.getTime() === tomorrow.getTime() ? 'tomorrow'
    : `around ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
  return <p className={className}>{`About ${estimate.perDay} ${estimate.perDay === 1 ? 'page' : 'pages'} a day · finish ${finish}`}</p>;
}
