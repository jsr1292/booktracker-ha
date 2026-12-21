import { describe, it, expect } from 'vitest';
import { rubberband, projectRelease, nearestIndex, springStep, velocityFrom, magnifyScale, clamp } from './tabLens';

describe('tab-lens maths', () => {
  it('clamp', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });
  it('rubberband is identity inside and resists outside', () => {
    expect(rubberband(50, 0, 100)).toBe(50);
    const past = rubberband(130, 0, 100);
    expect(past).toBeGreaterThan(100);
    expect(past).toBeLessThan(130);
    expect(rubberband(-30, 0, 100)).toBeCloseTo(-(past - 100));
    // formula: o*d*0.55/(d+0.55*o)
    expect(past).toBeCloseTo(100 + (30 * 100 * 0.55) / (100 + 0.55 * 30));
  });
  it('rubberband never exceeds range + d', () => {
    expect(rubberband(1e6, 0, 100)).toBeLessThanOrEqual(200);
  });
  it('projectRelease adds momentum', () => {
    expect(projectRelease(100, 0)).toBe(100);
    expect(projectRelease(100, 1000)).toBeCloseTo(100 + 499);
    expect(projectRelease(100, -1000)).toBeCloseTo(100 - 499);
  });
  it('nearestIndex', () => {
    const c = [50, 150, 250];
    expect(nearestIndex(10, c)).toBe(0);
    expect(nearestIndex(101, c)).toBe(1);
    expect(nearestIndex(400, c)).toBe(2);
    expect(nearestIndex(-400, c)).toBe(0);
  });
  it('velocityFrom uses the last 80ms', () => {
    const h = [
      { t: 0, x: 0 },
      { t: 100, x: 100 },
      { t: 140, x: 120 },
      { t: 180, x: 140 }
    ];
    expect(velocityFrom(h, 180)).toBeCloseTo(500);
    expect(velocityFrom([{ t: 0, x: 0 }], 0)).toBe(0);
    expect(velocityFrom([], 0)).toBe(0);
    expect(velocityFrom([{ t: 0, x: 0 }, { t: 500, x: 100 }], 1000)).toBe(0);
  });
  it('springStep converges to the target and bounces when underdamped', () => {
    let s = { x: 0, v: 0 };
    let max = 0;
    for (let i = 0; i < 600; i++) {
      s = springStep(s, 100, 1 / 60, 0.3, 0.8);
      max = Math.max(max, s.x);
    }
    expect(s.x).toBeCloseTo(100, 1);
    expect(Math.abs(s.v)).toBeLessThan(0.01);
    expect(max).toBeGreaterThan(100);
  });
  it('critically damped does not overshoot', () => {
    let s = { x: 0, v: 0 };
    let max = 0;
    for (let i = 0; i < 300; i++) {
      s = springStep(s, 1, 1 / 60, 0.3, 1);
      max = Math.max(max, s.x);
    }
    expect(max).toBeLessThanOrEqual(1.0001);
    expect(s.x).toBeCloseTo(1, 3);
  });
  it('springStep carries initial velocity', () => {
    const s = springStep({ x: 0, v: 1000 }, 0, 1 / 60, 0.3, 0.8);
    expect(s.x).toBeGreaterThan(0);
  });
  it('magnifyScale is 1 when the reach is not measured yet', () => {
    expect(magnifyScale(10, 0)).toBe(1);
    expect(magnifyScale(0, NaN)).toBe(1);
  });

  it('magnifyScale falls off smoothly with distance', () => {
    expect(magnifyScale(0, 100)).toBeCloseTo(1.12);
    expect(magnifyScale(100, 100)).toBeCloseTo(1);
    expect(magnifyScale(500, 100)).toBe(1);
    expect(magnifyScale(50, 100)).toBeGreaterThan(1);
    expect(magnifyScale(50, 100)).toBeLessThan(1.12);
  });
});
