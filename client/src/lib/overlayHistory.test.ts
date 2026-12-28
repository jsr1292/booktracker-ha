import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pushOverlay } from './overlayHistory';
const releases: (() => void)[] = [];
function push(back = vi.fn()) { const release = pushOverlay(back); releases.push(release); return release; }
function pop(depth: number) { window.dispatchEvent(new PopStateEvent('popstate', { state: { overlay: depth } })); }
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(history, 'go').mockImplementation(() => {}); vi.spyOn(history, 'back').mockImplementation(() => {}); history.replaceState(null, ''); });
afterEach(() => { releases.splice(0).reverse().forEach(fn => fn()); vi.runAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); });
test('Back closes only the top of two', () => {
  const first = vi.fn(), second = vi.fn(); push(first); push(second); pop(1);
  expect(second).toHaveBeenCalledOnce(); expect(first).not.toHaveBeenCalled();
});
test('closing by the app moves history back once', () => {
  const release = push(); release(); release(); vi.runAllTimers(); expect(history.go).toHaveBeenCalledExactlyOnceWith(-1);
});
test('release then push in the same tick leaves one entry', () => {
  const pushState = vi.spyOn(history, 'pushState'); const back = vi.fn(); push()(); push(back);
  vi.runAllTimers(); expect(pushState).toHaveBeenCalledOnce(); expect(history.go).not.toHaveBeenCalled();
  expect(history.state.overlay).toBe(1); pop(0); expect(back).toHaveBeenCalledOnce();
});
test('Back after release does not call onBack again', () => {
  const back = vi.fn(); push(back)(); vi.runAllTimers(); pop(0); expect(back).not.toHaveBeenCalled();
});
test('going Forward to a screen that has closed steps straight back', () => {
  pop(1); expect(history.back).toHaveBeenCalledOnce();
  push(); pop(2); expect(history.back).toHaveBeenCalledTimes(2);
});
test('after a reload the entry of a screen that was open no longer counts', async () => {
  history.replaceState({ overlay: 1, other: 'kept' }, ''); vi.resetModules();
  await import('./overlayHistory');
  expect(history.state).toEqual({ overlay: 0, other: 'kept' });
});
