import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Book } from '../types';

vi.mock('../lib/openLibrary', () => ({ fetchAuthorWorks: vi.fn(), fetchWorkRatings: vi.fn(), resolveAuthorKey: vi.fn().mockResolvedValue(null), getCoverUrl: vi.fn() }));
vi.mock('../lib/haptics', () => ({ haptics: {} }));
const { startReread, updateBook } = vi.hoisted(() => ({ startReread: vi.fn(), updateBook: vi.fn() }));
vi.mock('../lib/db', () => ({ startReread, updateBook }));
import BookPage from './BookPage';
import PushScreen from './PushScreen';

afterEach(() => { cleanup(); startReread.mockReset(); updateBook.mockReset(); confirmSpy?.mockRestore(); });
let confirmSpy: { mockRestore: () => void } | undefined;
const book = (current_page: number | null, pages: number | null = 100): Book => ({
  id: 1, title: 'Progress', author: 'Writer', status: 'reading', pages, current_page,
  created_at: '', updated_at: '',
});
const props = { log: [], onEdit: vi.fn(), onDelete: vi.fn(), onSaveProgress: vi.fn(), onMarkFinished: vi.fn(), onStartReading: vi.fn() };

test('links an Apple cover under the image with a quiet, safe external link', () => {
  const { rerender } = render(<BookPage book={finished({ cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/book/100x100bb.jpg#apple=es/123' })} {...props} />);
  const link = screen.getByRole('link', { name: 'View in Apple Books' });
  expect(link.getAttribute('href')).toBe('https://books.apple.com/es/book/id123');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  expect(link.classList.contains('bp-apple-link')).toBe(true);
  rerender(<BookPage book={finished({ cover_url: 'https://covers.openlibrary.org/b/id/1-L.jpg' })} {...props} />);
  expect(screen.queryByRole('link', { name: 'View in Apple Books' })).toBeNull();
});

const finishButtons = () => screen.queryAllByRole('button', { name: 'Mark as finished' });
const typePage = (from: string, to: string) => {
  fireEvent.click(screen.getByRole('button', { name: `${from}, edit` }));
  const input = screen.getByLabelText('Current page');
  fireEvent.change(input, { target: { value: to } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

test('reading progress saves and shows the new page, with finish action at the end', async () => {
  const onSaveProgress = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<BookPage book={book(20)} {...props} onSaveProgress={onSaveProgress} />);
  expect(finishButtons()).toHaveLength(1);
  expect(finishButtons()[0].classList.contains('btn-quiet')).toBe(true);
  typePage('Page 20 of 100', '100');
  await waitFor(() => expect(onSaveProgress).toHaveBeenCalledWith(100));
  rerender(<BookPage book={book(100)} {...props} onSaveProgress={onSaveProgress} />);
  expect(screen.getByRole('button', { name: 'Page 100 of 100, edit' })).toBeTruthy();
  await waitFor(() => expect(finishButtons()).toHaveLength(1));
  expect(finishButtons()[0].classList.contains('btn-primary')).toBe(true);
});

test('only one Mark as finished while the slider moves to the end and back', async () => {
  render(<BookPage book={book(20)} {...props} onSaveProgress={vi.fn().mockResolvedValue(undefined)} />);
  const slider = screen.getByRole('slider', { name: 'Reading progress' });
  fireEvent.keyDown(slider, { key: 'End' });
  await waitFor(() => expect(finishButtons().map(b => b.classList.contains('btn-primary'))).toEqual([true]));
  fireEvent.keyDown(slider, { key: 'Home' });
  await waitFor(() => expect(finishButtons().map(b => b.classList.contains('btn-quiet'))).toEqual([true]));
});

test('unknown progress shows no invented estimate', () => {
  render(<BookPage book={book(null)} {...props} />);
  expect(screen.getByRole('button', { name: 'Page – of 100, edit' })).toBeTruthy();
});

test('the book page shows the estimate below progress and follows only the saved page', () => {
  vi.stubEnv('TZ', 'Europe/Madrid');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
  try {
    const reading = { ...book(100, 105), date_started: '2026-12-19' };
    const { rerender } = render(<BookPage book={reading} {...props} log={[]} />);
    expect(screen.getByText('About 9 pages a day · finish tomorrow')).toBeTruthy();
    const estimate = screen.getByText('About 9 pages a day · finish tomorrow');
    expect(screen.getByRole('slider').compareDocumentPosition(estimate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(estimate.compareDocumentPosition(screen.getByRole('button', { name: 'Mark as finished' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(screen.getByText('About 9 pages a day · finish tomorrow')).toBeTruthy();
    rerender(<BookPage book={{ ...reading, current_page: 105 }} {...props} log={[]} />);
    expect(screen.queryByText('About 9 pages a day · finish tomorrow')).toBeNull();
  } finally { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); }
});

test('without a page count the page can still be typed: no slider, no "of null"', async () => {
  const onSaveProgress = vi.fn().mockResolvedValue(undefined);
  render(<BookPage book={book(null, null)} {...props} onSaveProgress={onSaveProgress} />);
  expect(screen.queryByRole('slider')).toBeNull();
  expect(document.body.textContent).not.toMatch(/of null|NaN|null pages/);
  typePage('Page –', '12');
  await waitFor(() => expect(onSaveProgress).toHaveBeenCalledWith(12));
  expect(finishButtons()).toHaveLength(1);
});

test('a failed Mark as finished shows why and can be tried again', async () => {
  const onMarkFinished = vi.fn().mockRejectedValue(new Error('Server down'));
  render(<BookPage book={book(100)} {...props} onMarkFinished={onMarkFinished} />);
  fireEvent.click(finishButtons()[0]);
  expect((await screen.findByRole('alert')).textContent).toBe('Server down');
  expect((finishButtons()[0] as HTMLButtonElement).disabled).toBe(false);
});

test.each([
  ['reading', 'Mark as finished', 'onMarkFinished'],
  ['planned', 'Start reading', 'onStartReading'],
  ['abandoned', 'Pick it up again', 'onStartReading'],
] as const)('a %s book offers "%s": no double submit, and a failure is explained', async (status, name, handler) => {
  let fail!: (e: Error) => void;
  const action = vi.fn(() => new Promise<void>((_, reject) => { fail = reject; }));
  render(<BookPage book={{ ...book(10), status }} {...props} {...{ [handler]: action }} />);
  const button = screen.getByRole('button', { name }) as HTMLButtonElement;
  fireEvent.click(button);
  fireEvent.click(button);
  expect(action).toHaveBeenCalledTimes(1);
  expect(button.disabled).toBe(true);
  fail(new Error('Offline'));
  expect((await screen.findByRole('alert')).textContent).toBe('Offline');
  expect(button.disabled).toBe(false);
});

test('a finished book shows its stars and a quiet Read again, and no progress', () => {
  render(<BookPage book={finished()} {...props} />);
  expect(screen.getByLabelText('Your rating: 4 out of 5')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Read again' }).classList.contains('btn-quiet')).toBe(true);
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Start reading' })).toBeNull();
});

test('Edit and Delete live in the menu, whose button sits in the screen bar', async () => {
  const onEdit = vi.fn();
  const onDelete = vi.fn();
  render(<PushScreen open onClose={vi.fn()} label="Progress"><BookPage book={book(10)} {...props} onEdit={onEdit} onDelete={onDelete} /></PushScreen>);
  const more = screen.getByRole('button', { name: 'Book options' });
  expect(more.closest('.push-screen__actions')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  fireEvent.click(more);
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Options' })).getByRole('button', { name: 'Edit' }));
  expect(onEdit).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Options' })).toBeNull());
  fireEvent.click(more);
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Options' })).getByRole('button', { name: 'Delete' }));
  expect(onDelete).toHaveBeenCalledTimes(1);
});

test('facts are one line of text and dates the next', () => {
  render(<BookPage book={finished({ pages: 272, genre: 'Fantasy', language: 'English', format: 'paper', date_started: '2024-01-01', date_finished: '2024-01-10' })} {...props} />);
  expect(screen.getByText('272 pages · Fantasy · English · Paper')).toBeTruthy();
  expect(screen.getByText('Started 1 January 2024 · Finished 10 January 2024')).toBeTruthy();
});

test('a long description is cut at 400 characters until More is pressed', () => {
  const description = 'a'.repeat(400) + 'THE END';
  render(<BookPage book={finished({ description })} {...props} />);
  expect(screen.queryByText(/THE END/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.getByText(description)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Less' }));
  expect(screen.queryByText(/THE END/)).toBeNull();
});

test('notes show, and "Add a note" opens Edit when there are none', () => {
  const onEdit = vi.fn();
  const { rerender } = render(<BookPage book={finished()} {...props} onEdit={onEdit} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
  expect(onEdit).toHaveBeenCalled();
  rerender(<BookPage book={finished({ notes: 'Loved it' })} {...props} onEdit={onEdit} />);
  expect(screen.getByText('Loved it')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add a note' })).toBeNull();
});

test('more by the author adds a work to the library', async () => {
  const ol = await import('../lib/openLibrary');
  vi.mocked(ol.resolveAuthorKey).mockResolvedValueOnce('OL1A');
  vi.mocked(ol.fetchAuthorWorks).mockResolvedValueOnce([{ key: '/works/OL2W', title: 'Other book', description: 'About it', coverId: null, year: null }]);
  const onAddBook = vi.fn();
  render(<BookPage book={finished()} {...props} onAddBook={onAddBook} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Other book' }));
  expect(onAddBook).toHaveBeenCalledWith({ title: 'Other book', author: 'Writer', cover_url: undefined, description: 'About it', status: 'planned', openlibrary_key: '/works/OL2W' });
});

test('a different book starts at the top with nothing left over', async () => {
  const onStartReading = vi.fn().mockRejectedValue(new Error('Offline'));
  const show = (b: Book) => <PushScreen open onClose={vi.fn()} label="x"><BookPage book={b} {...props} onStartReading={onStartReading} /></PushScreen>;
  const { rerender } = render(show({ ...book(null), status: 'planned' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start reading' }));
  await screen.findByRole('alert');
  const screenNode = document.querySelector('.push-screen')!;
  screenNode.scrollTop = 500;
  rerender(show({ ...book(null), id: 2, status: 'planned' }));
  expect(screenNode.scrollTop).toBe(0);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Book options' })).toHaveLength(1);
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
  render(<BookPage book={finished()} {...props} onReread={onReread} />);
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
  render(<BookPage book={finished()} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /Read again/ }));
  await screen.findByText('History is full');
});

test('Read again is only offered for finished books', () => {
  render(<BookPage book={book(10)} {...props} />);
  expect(screen.queryByRole('button', { name: /Read again/ })).toBeNull();
});

test('shows format, series line, tags and reading history, and links series and tags', () => {
  const onOpenSeries = vi.fn();
  const onOpenTag = vi.fn();
  render(<BookPage book={finished({
    format: 'audio', series: 'Dune Chronicles', series_index: 2, tags: ['classic', 'desert'],
    past_reads: [{ date_started: '2024-02-01', date_finished: '2024-02-20', rating: 5 }],
  })} {...props} onOpenSeries={onOpenSeries} onOpenTag={onOpenTag} />);
  expect(screen.getByText('Audio')).toBeTruthy(); // the facts line; this book has no pages or genre
  fireEvent.click(screen.getByRole('button', { name: 'Book 2 · Dune Chronicles' }));
  expect(onOpenSeries).toHaveBeenCalledWith('Dune Chronicles');
  fireEvent.click(screen.getByRole('button', { name: 'desert' }));
  expect(onOpenTag).toHaveBeenCalledWith('desert');
  expect(screen.getByRole('heading', { name: 'Reading history' })).toBeTruthy();
  expect(screen.getByText('Read 2 times')).toBeTruthy();
  expect(screen.getByLabelText('5 out of 5')).toBeTruthy();
});

test('community rating appears once loaded, and nothing shows without data', async () => {
  const { fetchWorkRatings } = await import('../lib/openLibrary');
  vi.mocked(fetchWorkRatings).mockResolvedValueOnce({ workKey: '/works/OL1W', average: 4.1, count: 2345 });
  const { unmount } = render(<BookPage book={finished()} {...props} openLibraryKey="/works/OL1W" />);
  await screen.findByText(/2,345 ratings on Open Library/);
  expect(screen.getByText('★ 4.1')).toBeTruthy();
  unmount();
  vi.mocked(fetchWorkRatings).mockResolvedValueOnce({ workKey: '/works/OL1W', average: null, count: null });
  render(<BookPage book={finished()} {...props} openLibraryKey="/works/OL1W" />);
  await waitFor(() => expect(fetchWorkRatings).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/on Open Library/)).toBeNull();
});


test('removing a history read confirms, saves only remaining entries and refreshes the book', async () => {
  const first = { date_started: '2024-01-01', date_finished: '2024-01-10', rating: 3 };
  const second = { date_started: null, date_finished: '2025-01-10', rating: 4 };
  const updated = finished({ past_reads: [second] });
  updateBook.mockResolvedValue(updated);
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const onReread = vi.fn();
  render(<BookPage book={finished({ past_reads: [first, second] })} {...props} onReread={onReread} />);
  const remove = screen.getByRole('button', { name: 'Remove read from January 1, 2024 – January 10, 2024' });
  expect(remove.classList.contains('bp-remove')).toBe(true); // 44×44 in BookPage.css
  fireEvent.click(remove);
  expect(updateBook).not.toHaveBeenCalled();
  fireEvent.click(remove);
  await waitFor(() => expect(updateBook).toHaveBeenCalledExactlyOnceWith(7, { past_reads: [second] }));
  await waitFor(() => expect(onReread).toHaveBeenCalledWith(updated));
});

test('a failed history removal shows its error and keeps the entry', async () => {
  updateBook.mockRejectedValue(new Error('Server unreachable'));
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BookPage book={finished({ past_reads: [{ date_started: null, date_finished: '2025-01-10', rating: 4 }] })} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove read from January 10, 2025' }));
  await screen.findByText('Server unreachable');
  expect(screen.getByRole('button', { name: 'Remove read from January 10, 2025' })).toBeTruthy();
});
