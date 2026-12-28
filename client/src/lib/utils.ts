/**
 * Utility functions for the Book Tracker PWA
 */

export function swipeRightAction(status: 'planned' | 'reading' | 'finished' | 'abandoned'):
  { label: 'Reading' | 'Finished'; status: 'reading' | 'finished' } {
  return status === 'reading'
    ? { label: 'Finished', status: 'finished' }
    : { label: 'Reading', status: 'reading' };
}

/** Calendar date in the device's timezone, for reading dates (not timestamps). */
export function localDateISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
