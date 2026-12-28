import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Toasts from './Toasts';
beforeEach(() => vi.useFakeTimers()); afterEach(() => { cleanup(); vi.useRealTimers(); });
test('portals, announces tones, actions and close', () => {
  const dismiss = vi.fn(), undo = vi.fn(); const { container } = render(<Toasts items={[{ id: '1', message: 'Page 163', action: { label: 'Undo', onClick: undo } }, { id: '2', message: 'Offline', tone: 'error', duration: 0 }]} onDismiss={dismiss} />);
  expect(container.contains(screen.getByRole('status'))).toBe(false); expect(screen.getByRole('alert').textContent).toContain('Offline');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' })); expect(undo).toHaveBeenCalledOnce();
  fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss notification' })[1]); expect(dismiss).toHaveBeenCalledWith('2');
});
test('defaults to five seconds and duration zero stays', () => {
  const dismiss = vi.fn(); render(<Toasts items={[{ id: '1', message: 'Saved' }, { id: '2', message: 'Error', duration: 0 }]} onDismiss={dismiss}/>);
  act(() => vi.advanceTimersByTime(4999)); expect(dismiss).not.toHaveBeenCalled(); act(() => vi.advanceTimersByTime(1)); expect(dismiss).toHaveBeenCalledExactlyOnceWith('1');
});
test('hover and focus pause the remaining lifetime, including overlapping pauses', () => {
  const dismiss = vi.fn(); render(<Toasts items={[{ id: '1', message: 'Saved', duration: 1000 }]} onDismiss={dismiss}/>);
  const toast = screen.getByRole('status'), close = screen.getByRole('button', { name: 'Dismiss notification' });
  act(() => vi.advanceTimersByTime(400)); fireEvent.mouseEnter(toast); fireEvent.focus(close); act(() => vi.advanceTimersByTime(2000));
  fireEvent.mouseLeave(toast); act(() => vi.advanceTimersByTime(2000)); expect(dismiss).not.toHaveBeenCalled();
  fireEvent.blur(close, { relatedTarget: document.body }); act(() => vi.advanceTimersByTime(599)); expect(dismiss).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1)); expect(dismiss).toHaveBeenCalledExactlyOnceWith('1');
});
test('a parent rerender does not restart the timer', () => {
  const dismiss = vi.fn(); const { rerender } = render(<Toasts items={[{ id: '1', message: 'Saved' }]} onDismiss={dismiss}/>);
  act(() => vi.advanceTimersByTime(4000)); rerender(<Toasts items={[{ id: '1', message: 'Saved' }]} onDismiss={id => dismiss(id)}/>);
  act(() => vi.advanceTimersByTime(1000)); expect(dismiss).toHaveBeenCalledOnce();
});
