import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import PageProgress from './PageProgress';
import type { Book } from '../types';
const book: Book = { id: 1, title: 'Piranesi', status: 'reading', pages: 272, current_page: 148, created_at: '', updated_at: '' };
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 328, left: 0, top: 0, height: 44 } as DOMRect);
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete (HTMLElement.prototype as Partial<HTMLElement>).setPointerCapture; });
function drag(dx: number, cancel = false) {
  const slider = screen.getByRole('slider'); fireEvent.pointerDown(slider, { clientX: 70, clientY: 10, button: 0 });
  fireEvent.pointerMove(slider, { clientX: 70 + dx, clientY: 10 });
  fireEvent(slider, new MouseEvent(cancel ? 'pointercancel' : 'pointerup', { bubbles: true, clientX: 70 + dx }));
}
async function settle() { await act(async () => {}); }
test('drag moves from the current page, saves once on release and keeps optimistic progress', async () => {
  const save = vi.fn().mockResolvedValue(undefined); const { rerender } = render(<PageProgress book={book} onSave={save}/>);
  const slider = screen.getByRole('slider'); fireEvent.pointerDown(slider, { clientX: 70, clientY: 10, button: 0 });
  fireEvent.pointerMove(slider, { clientX: 90, clientY: 10 }); expect(save).not.toHaveBeenCalled();
  expect(slider.getAttribute('aria-valuenow')).toBe('165'); fireEvent.pointerUp(slider, { clientX: 90 }); await settle();
  expect(save).toHaveBeenCalledExactlyOnceWith(165);
  rerender(<PageProgress book={{ ...book }} onSave={save}/>); expect(screen.getByRole('button', { name: 'Page 165 of 272, edit' })).toBeTruthy();
  rerender(<PageProgress book={{ ...book, current_page: 165 }} onSave={save}/>); expect(slider.getAttribute('aria-valuenow')).toBe('165');
});
test('taps, small movements, vertical gestures and cancellation save nothing', () => {
  const save = vi.fn(); render(<PageProgress book={book} onSave={save}/>);
  drag(0); drag(5); drag(50, true);
  const slider = screen.getByRole('slider'); fireEvent.pointerDown(slider, { clientX: 0, clientY: 0, button: 0 });
  fireEvent.pointerMove(slider, { clientX: 10, clientY: 40 }); fireEvent.pointerUp(slider);
  expect(save).not.toHaveBeenCalled(); expect(slider.getAttribute('aria-valuenow')).toBe('148');
});
test('a rejected save restores the old page and explains why', async () => {
  const save = vi.fn().mockRejectedValue(new Error('Offline: try again when connected'));
  render(<PageProgress book={book} onSave={save}/>); drag(20); await settle();
  expect(screen.getByRole('button', { name: 'Page 148 of 272, edit' })).toBeTruthy(); expect(screen.getByRole('alert').textContent).toContain('Offline');
});
test('typed page saves once on Enter or blur; Escape cancels', async () => {
  const save = vi.fn().mockResolvedValue(undefined); render(<PageProgress book={book} onSave={save}/>);
  fireEvent.click(screen.getByRole('button', { name: /edit/ })); let input = screen.getByRole('spinbutton', { name: 'Current page' });
  fireEvent.change(input, { target: { value: '163' } }); fireEvent.keyDown(input, { key: 'Enter' }); fireEvent.blur(input); await settle();
  expect(save).toHaveBeenCalledExactlyOnceWith(163);
  fireEvent.click(screen.getByRole('button', { name: /edit/ })); input = screen.getByRole('spinbutton'); fireEvent.change(input, { target: { value: '170' } }); fireEvent.blur(input); await settle();
  expect(save).toHaveBeenLastCalledWith(170);
  fireEvent.click(screen.getByRole('button', { name: /edit/ })); input = screen.getByRole('spinbutton'); fireEvent.change(input, { target: { value: '180' } }); fireEvent.keyDown(input, { key: 'Escape' }); fireEvent.blur(input);
  expect(save).toHaveBeenCalledTimes(2);
});
test.each(['0', '-1', '1.5', '273'])('rejects invalid typed page %s', value => {
  const save = vi.fn(); render(<PageProgress book={book} onSave={save}/>); fireEvent.click(screen.getByRole('button', { name: /edit/ }));
  const input = screen.getByRole('spinbutton'); fireEvent.change(input, { target: { value } }); fireEvent.keyDown(input, { key: 'Enter' });
  expect(save).not.toHaveBeenCalled(); expect(screen.getByRole('alert').textContent).toBe('Enter a page from 1 to 272');
});
test('no page count has no slider, but the number can still be edited', async () => {
  const save = vi.fn().mockResolvedValue(undefined); render(<PageProgress book={{ ...book, pages: null, current_page: null }} onSave={save}/>);
  expect(screen.queryByRole('slider')).toBeNull(); const number = screen.getByRole('button', { name: 'Page –, edit' }); expect(number.textContent).toBe('–');
  fireEvent.click(number); const input = screen.getByRole('spinbutton'); fireEvent.change(input, { target: { value: '10' } }); fireEvent.keyDown(input, { key: 'Enter' }); await settle(); expect(save).toHaveBeenCalledWith(10);
});
test('a null current page displays a dash and starts scrubbing at zero', async () => {
  const save = vi.fn().mockResolvedValue(undefined); render(<PageProgress book={{ ...book, current_page: null }} onSave={save}/>);
  expect(screen.getByRole('button', { name: 'Page – of 272, edit' })).toBeTruthy(); drag(20); await settle(); expect(save).toHaveBeenCalledWith(17);
});
test('keyboard keys debounce for 600ms and blur flushes a pending change', async () => {
  const save = vi.fn().mockResolvedValue(undefined); render(<PageProgress book={book} onSave={save}/>); const slider = screen.getByRole('slider');
  fireEvent.keyDown(slider, { key: 'ArrowRight' }); fireEvent.keyDown(slider, { key: 'ArrowUp' }); fireEvent.keyDown(slider, { key: 'PageUp' });
  fireEvent.keyDown(slider, { key: 'ArrowLeft' }); fireEvent.keyDown(slider, { key: 'ArrowDown' }); fireEvent.keyDown(slider, { key: 'PageDown' }); fireEvent.keyDown(slider, { key: 'End' });
  act(() => vi.advanceTimersByTime(599)); expect(save).not.toHaveBeenCalled(); await act(async () => vi.advanceTimersByTime(1)); expect(save).toHaveBeenCalledExactlyOnceWith(272);
  fireEvent.keyDown(slider, { key: 'Home' }); fireEvent.blur(slider); await settle(); expect(save).toHaveBeenLastCalledWith(null);
  act(() => vi.advanceTimersByTime(600)); expect(save).toHaveBeenCalledTimes(2);
});
test('dragging to zero saves null; the finish action appears at the end', async () => {
  const save = vi.fn().mockResolvedValue(undefined), finish = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<PageProgress book={book} onSave={save} onFinish={finish}/>); drag(-328); await settle(); expect(save).toHaveBeenCalledExactlyOnceWith(null);
  rerender(<PageProgress book={{ ...book, current_page: 272 }} onSave={save} onFinish={finish}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Mark as finished' })); await settle(); expect(finish).toHaveBeenCalledOnce();
});

test('an empty page field closes without saving or complaining', () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<PageProgress book={{ id: 3, title: 'B', status: 'reading', pages: 100, current_page: null, created_at: '', updated_at: '' }} onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: /edit$/ }));
  fireEvent.blur(screen.getByLabelText('Current page'));
  expect(screen.queryByLabelText('Current page')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
});

test('leaving the screen right after a key press still saves', () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const { unmount } = render(<PageProgress book={{ id: 3, title: 'B', status: 'reading', pages: 100, current_page: 10, created_at: '', updated_at: '' }} onSave={onSave} />);
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
  unmount();
  expect(onSave).toHaveBeenCalledExactlyOnceWith(11);
});
test('a finger that lands on the thumb keeps dragging when the slider takes the pointer over', async () => {
  const save = vi.fn().mockResolvedValue(undefined); render(<PageProgress book={book} onSave={save}/>);
  const slider = screen.getByRole('slider'), thumb = slider.querySelector('.page-progress__thumb')!;
  fireEvent.pointerDown(thumb, { clientX: 70, clientY: 10, button: 0 });
  fireEvent.pointerMove(thumb, { clientX: 80, clientY: 10 });
  // The browser gives a touch to the element under it, and reports the loss there when the slider captures it.
  fireEvent(thumb, new MouseEvent('lostpointercapture', { bubbles: true }));
  fireEvent.pointerMove(slider, { clientX: 90, clientY: 10 }); fireEvent.pointerUp(slider, { clientX: 90 }); await settle();
  expect(save).toHaveBeenCalledExactlyOnceWith(165);
});
test('losing the pointer from the slider itself puts the page back', () => {
  const save = vi.fn(); render(<PageProgress book={book} onSave={save}/>); const slider = screen.getByRole('slider');
  fireEvent.pointerDown(slider, { clientX: 70, clientY: 10, button: 0 }); fireEvent.pointerMove(slider, { clientX: 90, clientY: 10 });
  fireEvent(slider, new MouseEvent('lostpointercapture', { bubbles: true })); fireEvent.pointerUp(slider, { clientX: 90 });
  expect(save).not.toHaveBeenCalled(); expect(slider.getAttribute('aria-valuenow')).toBe('148');
});
