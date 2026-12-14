import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Book } from '../types';

vi.mock('../lib/openLibrary', () => ({ fetchAuthorWorks: vi.fn(), fetchWorkRatings: vi.fn(), resolveAuthorKey: vi.fn().mockResolvedValue(null), getCoverUrl: vi.fn() }));
vi.mock('../lib/haptics', () => ({ haptics: {} }));
const startReread = vi.hoisted(() => vi.fn());
vi.mock('../lib/db', () => ({ startReread }));
import BookDetailSheet from './BookDetailSheet';

afterEach(() => { cleanup(); startReread.mockReset(); confirmSpy?.mockRestore(); });
let confirmSpy: { mockRestore: () => void } | undefined;
const book = (current_page: number | null, pages: number | null = 100): Book => ({
  id: 1, title: 'Progress', author: 'Writer', status: 'reading', pages, current_page,
  created_at: '', updated_at: '',
});
const props = { onEdit: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() };

test('reading progress saves and shows the new page, with finish action at the end', async () => {
  const onSaveProgress = vi.fn().mockResolvedValue(book(100));
  const onMarkFinished = vi.fn();
  const { rerender } = render(<BookDetailSheet book={book(20)} {...props} onSaveProgress={onSaveProgress} onMarkFinished={onMarkFinished} />);
  expect(screen.getByText('p. 20 / 100')).toBeTruthy();
  expect(screen.queryByText('Mark as finished')).toBeNull();
  fireEvent.change(screen.getByLabelText('Current page'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save progress' }));
  await waitFor(() => expect(onSaveProgress).toHaveBeenCalledWith(100));
  rerender(<BookDetailSheet book={book(100)} {...props} onSaveProgress={onSaveProgress} onMarkFinished={onMarkFinished} />);
  expect(screen.getByText('p. 100 / 100')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Mark as finished' })).toBeTruthy();
});

test('unknown progress shows no invented estimate', () => {
  render(<BookDetailSheet book={book(null)} {...props} onSaveProgress={vi.fn()} />);
  expect(screen.queryByText(/p\. .* \/ 100/)).toBeNull();
});

test('a failed Mark as finished shows why', async () => {
  const book = { id: 1, title: 'B', status: 'reading', pages: 10, current_page: 10, created_at: '', updated_at: '' } as Book;
  render(<BookDetailSheet book={book} onEdit={vi.fn()} onDelete={vi.fn()} onClose={vi.fn()} onSaveProgress={vi.fn()} onMarkFinished={vi.fn().mockRejectedValue(new Error('Server down'))} />);
  fireEvent.click(screen.getByRole('button', { name: 'Mark as finished' }));
  await screen.findByText('Server down');
});

const finished = (extra: Partial<Book> = {}): Book => ({
  id: 7, title: 'Done', author: 'Writer', status: 'finished', date_started: '2026-01-01', date_finished: '2026-01-10', rating: 4,
  created_at: '', updated_at: '', ...extra,
});

test('Read again asks first, then calls startReread and reports the updated book', async () => {
  const updated = finished({ status: 'reading' });
  startReread.mockResolvedValue(updated);
  const onReread = vi.fn();
  const confirm = confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<BookDetailSheet book={finished()} {...props} onReread={onReread} />);
  fireEvent.click(screen.getByRole('button', { name: /Read again/ }));
  expect(startReread).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Read again/ }));
  await waitFor(() => expect(startReread).toHaveBeenCalledWith(7));
  await waitFor(() => expect(onReread).toHaveBeenCalledWith(updated));
  expect(confirm).toHaveBeenCalledTimes(2);
});

test('Read again shows the error when it is refused', async () => {
  startReread.mockRejectedValue(new Error('History is full'));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BookDetailSheet book={finished()} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /Read again/ }));
  await screen.findByText('History is full');
});

test('Read again is only offered for finished books', () => {
  render(<BookDetailSheet book={book(10)} {...props} />);
  expect(screen.queryByRole('button', { name: /Read again/ })).toBeNull();
});

test('shows format, series line, tags and reading history, and links series and tags', () => {
  const onOpenSeries = vi.fn();
  const onOpenTag = vi.fn();
  render(<BookDetailSheet book={finished({
    format: 'audio', series: 'Dune Chronicles', series_index: 2, tags: ['classic', 'desert'],
    past_reads: [{ date_started: '2024-02-01', date_finished: '2024-02-20', rating: 5 }],
  })} {...props} onOpenSeries={onOpenSeries} onOpenTag={onOpenTag} />);
  expect(screen.getByText('Audio')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Book 2 · Dune Chronicles' }));
  expect(onOpenSeries).toHaveBeenCalledWith('Dune Chronicles');
  fireEvent.click(screen.getByRole('button', { name: 'desert' }));
  expect(onOpenTag).toHaveBeenCalledWith('desert');
  expect(screen.getByText(/Reading history · Read 2 times/)).toBeTruthy();
  expect(screen.getByLabelText('5 out of 5')).toBeTruthy();
});

test('community rating appears once loaded, and nothing shows without data', async () => {
  const { fetchWorkRatings } = await import('../lib/openLibrary');
  vi.mocked(fetchWorkRatings).mockResolvedValueOnce({ workKey: '/works/OL1W', average: 4.1, count: 2345 });
  const { unmount } = render(<BookDetailSheet book={finished()} {...props} openLibraryKey="/works/OL1W" />);
  await screen.findByText(/2,345 ratings on Open Library/);
  expect(screen.getByText('★ 4.1')).toBeTruthy();
  unmount();
  vi.mocked(fetchWorkRatings).mockResolvedValueOnce({ workKey: '/works/OL1W', average: null, count: null });
  render(<BookDetailSheet book={finished()} {...props} openLibraryKey="/works/OL1W" />);
  await waitFor(() => expect(fetchWorkRatings).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/on Open Library/)).toBeNull();
});
