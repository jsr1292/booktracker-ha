import { StrictMode, useRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import PushScreen, { useDialogFocus } from './PushScreen';
import BottomSheet from './BottomSheet';
import Toasts from './Toasts';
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
function Form() {
  const ref = useRef<HTMLDivElement>(null); useDialogFocus(ref, () => {}, 220);
  return <div ref={ref} role="dialog" aria-label="Edit book" tabIndex={-1}><input aria-label="Title" /></div>;
}
test('a form opened from a sheet keeps the focus when the sheet has slid away, and gives it to the page below when it closes', () => {
  const view = (sheet: boolean, form: boolean) => <>
    <PushScreen open onClose={vi.fn()} label="Book"><button>Options</button></PushScreen>
    <BottomSheet open={sheet} onClose={vi.fn()}><button>Edit</button></BottomSheet>
    {form && <Form />}
  </>;
  const { rerender } = render(view(false, false));
  screen.getByRole('button', { name: 'Options' }).focus();
  rerender(view(true, false)); screen.getByRole('button', { name: 'Edit' }).focus();
  rerender(view(false, true)); const form = screen.getByRole('dialog', { name: 'Edit book' });
  expect(document.activeElement).toBe(form);
  act(() => vi.advanceTimersByTime(300));
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull(); expect(document.activeElement).toBe(form);
  rerender(view(false, false)); expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Book' }));
});
test('Tab reaches the Undo of a toast shown over an open page, and comes back', () => {
  const undo = { id: 'progress', message: 'Page 80', action: { label: 'Undo', onClick: vi.fn() } };
  render(<><Toasts items={[undo]} onDismiss={vi.fn()} /><PushScreen open onClose={vi.fn()} label="Book"><button>Last</button></PushScreen></>);
  const tab = (shiftKey = false) => fireEvent.keyDown(document, { key: 'Tab', shiftKey });
  const back = screen.getByRole('button', { name: 'Back' }), last = screen.getByRole('button', { name: 'Last' });
  last.focus(); tab(); expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' }));
  tab(); tab(); expect(document.activeElement).toBe(back);
  tab(true); tab(true); tab(true); expect(document.activeElement).toBe(last);
});
