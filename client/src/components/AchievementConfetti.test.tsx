import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import Confetti from './AchievementConfetti';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('reduced motion shows no confetti and still completes', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const done = vi.fn();
  const { container } = render(<Confetti x={1} y={1} onComplete={done} />);
  expect(container.querySelector('canvas')).toBeNull();
  expect(done).toHaveBeenCalledTimes(1);
});
