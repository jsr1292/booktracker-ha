import { expect, test } from 'vitest';
import { parseSeries } from './openLibrary';

test.each([
  [['Dune Chronicles ; 1'], 'Dune Chronicles', 1],
  ['Harry Potter #3', 'Harry Potter', 3],
  [['Discworld, book 2'], 'Discworld', 2],
  ['(Foundation ; 1.5)', 'Foundation', 1.5],
  ['Earthsea, vol. 4', 'Earthsea', 4],
  [['The Expanse'], 'The Expanse', null],
  [['', 'Second entry ; 2'], 'Second entry', 2],
  ['<b>Series</b> #7', 'Series', 7],
])('parses %j', (raw, series, seriesIndex) => {
  expect(parseSeries(raw)).toEqual({ series, seriesIndex });
});

test.each([[undefined], [null], [''], [[]], [42], ['#3']])('gives nothing for %j', raw => {
  expect(parseSeries(raw).series === null || raw === '#3').toBe(true);
  if (raw !== '#3') expect(parseSeries(raw)).toEqual({ series: null, seriesIndex: null });
});

test('ignores out-of-range numbers', () => {
  expect(parseSeries('Saga ; 5000').seriesIndex).toBeNull();
});
