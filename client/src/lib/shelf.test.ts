import { expect, test } from 'vitest';
import { shelfLayout } from './shelf';

test.each([
  [7, 12, 7, 5, false], [0, 1, 0, 1, false], [14, 12, 14, 0, false],
  [13, 24, 13, 11, false], [3, 25, 3, 0, true], [40, 100, 12, 0, true],
  [30, 12, 24, 0, false], [0, 13, 0, 13, false],
])('lays out %i reads against %i', (reads, goal, covers, empty, bar) => {
  expect(shelfLayout(Number(reads), Number(goal))).toEqual({ covers, empty, bar });
});
