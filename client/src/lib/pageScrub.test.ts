import { expect, test } from 'vitest';
import { pageAt } from './pageScrub';

test.each([[148, 0, 328, 272, 148], [148, 328, 328, 272, 272], [148, -328, 328, 272, 0], [100, 10, 0, 272, 100], [0, 1.2, 328, 272, 1]])('scrubs from %i by %i', (start, dx, width, max, expected) => {
  expect(pageAt(start, dx, width, max)).toBe(expected);
});
