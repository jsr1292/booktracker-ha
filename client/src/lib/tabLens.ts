/** Pure maths for the tab bar "lens" gesture (rubber band, release projection, spring). */

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Identity inside [min, max]; past the ends it resists (UIScrollView-style). */
export function rubberband(x: number, min: number, max: number, coefficient = 0.55): number {
  const d = max - min;
  if (x >= min && x <= max) return x;
  const edge = x < min ? min : max;
  const over = Math.abs(x - edge);
  const eased = (over * d * coefficient) / (d + coefficient * over);
  return x < min ? edge - eased : edge + eased;
}

/** Where the lens would come to rest: x + v * rate / (1 - rate), v in px/s (UIScrollView deceleration). */
export function projectRelease(x: number, v: number, rate = 0.998): number {
  return x + (v / 1000) * (rate / (1 - rate));
}

export function nearestIndex(x: number, centers: number[]): number {
  let best = 0;
  for (let i = 1; i < centers.length; i++) {
    if (Math.abs(centers[i] - x) < Math.abs(centers[best] - x)) best = i;
  }
  return best;
}

/** Velocity in px/s from pointer samples within the last `windowMs`. */
export function velocityFrom(history: { t: number; x: number }[], now: number, windowMs = 80): number {
  const recent = history.filter((h) => now - h.t <= windowMs);
  if (recent.length < 2) return 0;
  const a = recent[0];
  const b = recent[recent.length - 1];
  return b.t === a.t ? 0 : ((b.x - a.x) / (b.t - a.t)) * 1000;
}

export interface SpringState {
  x: number;
  v: number;
}

/** One step of a damped spring (response = period in s, damping = ratio, 1 = critical). Substepped for stability. */
export function springStep(s: SpringState, target: number, dt: number, response = 0.3, damping = 0.8): SpringState {
  const omega = (2 * Math.PI) / response;
  const k = omega * omega;
  const c = 2 * damping * omega;
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;
  let { x, v } = s;
  for (let i = 0; i < steps; i++) {
    v += (-k * (x - target) - c * v) * h;
    x += v * h;
  }
  return { x, v };
}

export const settled = (s: SpringState, target: number, eps = 0.01) => Math.abs(s.x - target) < eps && Math.abs(s.v) < eps;

/** Icon/label scale by distance to the lens centre: max at 0, 1 at `reach` and beyond, smooth cosine falloff. */
export function magnifyScale(distance: number, reach: number, max = 1.12): number {
  if (!(reach > 0)) return 1;
  const t = clamp(Math.abs(distance) / reach, 0, 1);
  return 1 + (max - 1) * (0.5 + 0.5 * Math.cos(Math.PI * t));
}
