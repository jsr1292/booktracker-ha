export interface ShelfLayout { covers: number; empty: number; bar: boolean }

export function shelfLayout(reads: number, goal: number): ShelfLayout {
  const bar = goal > 24;
  return { covers: Math.min(reads, bar ? 12 : 24), empty: bar ? 0 : Math.max(0, goal - reads), bar };
}
