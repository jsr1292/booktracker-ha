import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import PushScreen from './PushScreen';
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(history, 'go').mockImplementation(() => {}); history.replaceState(null, ''); });
afterEach(() => { cleanup(); vi.runAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });
test('portals, focuses, traps Tab and restores the opener', () => {
  const opener = document.createElement('button'); document.body.append(opener); opener.focus();
  const { container, rerender } = render(<PushScreen open onClose={vi.fn()} title="Book" label="Book details"><button>Last</button></PushScreen>);
  const dialog = screen.getByRole('dialog', { name: 'Book details' });
  expect(container.contains(dialog)).toBe(false); expect(document.activeElement).toBe(dialog);
  screen.getByRole('button', { name: 'Last' }).focus(); fireEvent.keyDown(document, { key: 'Tab' });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back' }));
  rerender(<PushScreen open={false} onClose={vi.fn()} label="Book details">Text</PushScreen>);
  expect(document.activeElement).toBe(opener); opener.remove();
});
test('back button exits before closing', () => {
  const close = vi.fn(); render(<PushScreen open onClose={close} label="Book">Text</PushScreen>);
  fireEvent.click(screen.getByRole('button', { name: 'Back' })); expect(close).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(280)); expect(close).toHaveBeenCalledOnce();
});
test('Escape closes only the top screen', () => {
  const first = vi.fn(), second = vi.fn();
  render(<><PushScreen open onClose={first} label="First">Text</PushScreen><PushScreen open onClose={second} label="Second">Text</PushScreen></>);
  fireEvent.keyDown(document, { key: 'Escape' }); act(() => vi.advanceTimersByTime(280));
  expect(second).toHaveBeenCalledOnce(); expect(first).not.toHaveBeenCalled();
});
test('history Back closes immediately and StrictMode does not add a duplicate entry', () => {
  const close = vi.fn(); render(<StrictMode><PushScreen open onClose={close} label="Book">Text</PushScreen></StrictMode>);
  expect(history.state.overlay).toBe(1);
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { overlay: 0 } })));
  expect(close).toHaveBeenCalledOnce();
});
