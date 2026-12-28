import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import BottomSheet from './BottomSheet';
import PushScreen from './PushScreen';
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('PointerEvent', MouseEvent); vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 390, height: 500, top: 100 } as DOMRect); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
test('portal dialog focuses and returns focus after an animated close', () => {
  const opener = document.createElement('button'); document.body.append(opener); opener.focus();
  const close = vi.fn(); const { container, rerender } = render(<BottomSheet open onClose={close} title="Options">Content</BottomSheet>);
  const dialog = screen.getByRole('dialog', { name: 'Options' }); expect(container.contains(dialog)).toBe(false); expect(document.activeElement).toBe(dialog);
  fireEvent.keyDown(document, { key: 'Escape' }); expect(close).not.toHaveBeenCalled(); act(() => vi.advanceTimersByTime(280)); expect(close).toHaveBeenCalledOnce();
  rerender(<BottomSheet open={false} onClose={close} title="Options">Content</BottomSheet>); act(() => vi.advanceTimersByTime(280));
  expect(screen.queryByRole('dialog')).toBeNull(); expect(document.activeElement).toBe(opener); opener.remove();
});
test('external close retains the sheet during exit', () => {
  const { rerender } = render(<BottomSheet open onClose={vi.fn()}>Content</BottomSheet>);
  rerender(<BottomSheet open={false} onClose={vi.fn()}>Content</BottomSheet>);
  expect(screen.getByRole('dialog')).toBeTruthy(); act(() => vi.advanceTimersByTime(280)); expect(screen.queryByRole('dialog')).toBeNull();
});
test.each(['distance', 'flick', 'backdrop'])('%s closes the sheet', mode => {
  const close = vi.fn(); render(<BottomSheet open onClose={close}>Content</BottomSheet>);
  if (mode === 'backdrop') fireEvent.click(screen.getByRole('button', { name: 'Close sheet' }));
  else {
    const handle = screen.getByRole('button', { name: 'Drag to close' });
    fireEvent.pointerDown(handle, { clientY: 100, button: 0 }); act(() => vi.advanceTimersByTime(mode === 'distance' ? 1000 : 20));
    fireEvent.pointerMove(handle, { clientY: mode === 'distance' ? 200 : 130 }); fireEvent.pointerUp(handle, { clientY: mode === 'distance' ? 200 : 130 });
  }
  act(() => vi.advanceTimersByTime(280)); expect(close).toHaveBeenCalledOnce();
});
test('short drags spring back, cancellation and scrolled content do not close', () => {
  const close = vi.fn(); render(<BottomSheet open onClose={close}>Content</BottomSheet>);
  const handle = screen.getByRole('button', { name: 'Drag to close' });
  fireEvent.pointerDown(handle, { clientY: 100, button: 0 }); act(() => vi.advanceTimersByTime(1000)); fireEvent.pointerMove(handle, { clientY: 130 }); fireEvent.pointerUp(handle, { clientY: 130 });
  fireEvent.pointerDown(handle, { clientY: 100, button: 0 }); fireEvent.pointerMove(handle, { clientY: 200 }); fireEvent.pointerCancel(handle);
  const content = screen.getByText('Content'); Object.defineProperty(content, 'scrollTop', { value: 30 });
  fireEvent.pointerDown(content, { clientY: 100, button: 0 }); fireEvent.pointerMove(content, { clientY: 250 }); fireEvent.pointerUp(content, { clientY: 250 });
  act(() => vi.advanceTimersByTime(280)); expect(close).not.toHaveBeenCalled();
});
test('reopening during an external exit cancels that exit', () => {
  const close = vi.fn(); const { rerender } = render(<BottomSheet open onClose={close}>Content</BottomSheet>);
  rerender(<BottomSheet open={false} onClose={close}>Content</BottomSheet>); act(() => vi.advanceTimersByTime(100));
  rerender(<BottomSheet open onClose={close}>Content</BottomSheet>); act(() => vi.advanceTimersByTime(300));
  expect(screen.getByRole('dialog')).toBeTruthy(); expect(close).not.toHaveBeenCalled();
});
test('the click generated after a short handle drag does not close it', () => {
  const close = vi.fn(); render(<BottomSheet open onClose={close}>Content</BottomSheet>);
  const handle = screen.getByRole('button', { name: 'Drag to close' });
  fireEvent.pointerDown(handle, { clientY: 100, button: 0 }); act(() => vi.advanceTimersByTime(1000));
  fireEvent.pointerMove(handle, { clientY: 130 }); fireEvent.pointerUp(handle); fireEvent.click(handle);
  act(() => vi.advanceTimersByTime(280)); expect(close).not.toHaveBeenCalled();
});
test('touches in a sheet or a pushed screen do not reach the page that opened it', () => {
  const page = vi.fn();
  render(<div onTouchStart={page} onTouchMove={page}><BottomSheet open onClose={vi.fn()}>In sheet</BottomSheet><PushScreen open onClose={vi.fn()} label="Book">In screen</PushScreen></div>);
  for (const text of ['In sheet', 'In screen']) {
    fireEvent.touchStart(screen.getByText(text), { touches: [{ clientY: 10 }] }); fireEvent.touchMove(screen.getByText(text), { touches: [{ clientY: 90 }] });
  }
  expect(page).not.toHaveBeenCalled();
});
