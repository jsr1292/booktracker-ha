export function pageAt(startPage: number, dx: number, trackWidth: number, max: number): number {
  if (trackWidth === 0) return startPage;
  return Math.max(0, Math.min(max, Math.round(startPage + dx / trackWidth * max)));
}
