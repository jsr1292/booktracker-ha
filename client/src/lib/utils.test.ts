import { expect, test, vi } from 'vitest';
import { swipeRightAction } from './utils';

test.each([
  ['planned', 'Reading', 'reading'],
  ['reading', 'Finished', 'finished'],
  ['finished', 'Reading', 'reading'],
  ['abandoned', 'Reading', 'reading'],
] as const)('%s swipes right to %s', (status, label, nextStatus) => {
  expect(swipeRightAction(status)).toEqual({ label, status: nextStatus });
});


test('localDateISO uses the calendar date near midnight in Madrid (UTC+1)', async () => {
  vi.stubEnv('TZ', 'Europe/Madrid');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-13T23:30:00Z'));
  try {
    const utils = await import('./utils');
    expect(new Date().getTimezoneOffset()).toBe(-60);
    expect(utils.localDateISO()).toBe('2026-12-14');
  } finally { vi.useRealTimers(); vi.unstubAllEnvs(); }
});
