import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import Charts from './Charts';

afterEach(cleanup);
const stats = { genre_distribution: [] } as any;
const book = (date: string, rating: number) => ({ status: 'finished', date_finished: date, rating, title: 'A', author: 'B' }) as any;

test('monthly bars are a single series', () => {
  render(<Charts stats={stats} books={[book('2026-09-03', 1), book('2026-10-04', 2)]} />);
  const bars = screen.getByText('Books by month').closest('section')!.querySelectorAll('[data-bar]');
  expect(bars).toHaveLength(2);
  expect([...bars].map(bar => bar.className)).toEqual(['st-col__bar', 'st-col__bar']);
});

test('equal rating counts retain distinct bucket labels', () => {
  render(<Charts stats={stats} books={[book('2026-10-01', 1), book('2026-10-02', 2)]} />);
  const rating = screen.getByText('Ratings').closest('section')!;
  expect([...rating.querySelectorAll('[data-label]')].map(node => node.textContent)).toEqual(['★', '★★', '★★★', '★★★★', '★★★★★']);
});

test('labels are real text, not stretched with the SVG', () => {
  render(<Charts stats={{ genre_distribution: [{ genre: 'A very long genre name', count: 2 }] } as any} books={[book('2026-09-03', 1)]} />);
  expect(document.querySelector('svg text')).toBeNull();
  expect(screen.getByText('A very long genre name')).toBeTruthy();
  expect(screen.getByText('Sep')).toBeTruthy();
});

test('genres are sorted bars', () => {
  render(<Charts stats={{ genre_distribution: [{ genre: 'Few', count: 1 }, { genre: 'Many', count: 4 }] } as any} books={[]} />);
  expect([...document.querySelectorAll('.st-genre__name')].map(node => node.textContent)).toEqual(['Many', 'Few']);
});
