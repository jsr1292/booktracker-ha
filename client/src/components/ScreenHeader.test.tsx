import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ScreenHeader, { HeaderButton } from './ScreenHeader';
vi.mock('./SyncStatus', () => ({ default: () => <span>Sync state</span> }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
test('one heading, sync before actions, accessible header button', () => {
  const click = vi.fn(); render(<ScreenHeader title="Reading" actions={<HeaderButton icon="user" label="Account" onClick={click} dot />} />);
  expect(screen.getAllByRole('heading')).toHaveLength(1);
  const action = screen.getByRole('button', { name: 'Account' }); fireEvent.click(action); expect(click).toHaveBeenCalledOnce();
  expect(screen.getByText('Sync state').compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
test('the compact title appears once the large title starts to leave', () => {
  let observe!: IntersectionObserverCallback;
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: IntersectionObserverCallback) { observe = cb; } observe() {} disconnect() {} });
  const { container } = render(<ScreenHeader title="Library" />);
  act(() => observe([{ intersectionRatio: 0.4 }] as IntersectionObserverEntry[], {} as IntersectionObserver));
  expect(container.querySelector('.screen-header__bar')?.classList.contains('is-scrolled')).toBe(true);
  act(() => observe([{ intersectionRatio: 1 }] as IntersectionObserverEntry[], {} as IntersectionObserver));
  expect(container.querySelector('.screen-header__bar')?.classList.contains('is-scrolled')).toBe(false);
});
test('the observer leaves the large title row visible at rest', () => {
  let options: IntersectionObserverInit | undefined;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 72 } as DOMRect);
  vi.stubGlobal('IntersectionObserver', class { constructor(_cb: IntersectionObserverCallback, opts: IntersectionObserverInit) { options = opts; } observe() {} disconnect() {} });
  render(<ScreenHeader title="Library"/>);
  expect(options?.rootMargin).toBe('-20px 0px 0px 0px');
  vi.restoreAllMocks();
});
