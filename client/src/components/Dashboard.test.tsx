import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dashboard from './Dashboard';
import type { Book } from '../types';

afterEach(cleanup);
const props = { books: [] as Book[], log: [], readingGoal: 12, onSaveGoal: vi.fn(), onAddBook: vi.fn(), onBookClick: vi.fn(), onSaveProgress: vi.fn(), onFinishBook: vi.fn(),
  onOpenLibrary: vi.fn(), onOpenStats: vi.fn(), onOpenAccount: vi.fn() };
const year = new Date().getFullYear();
const book = (id: number, patch: Partial<Book> = {}): Book => ({ id, title: `Book ${id}`, author: `Author ${id}`, status: 'reading', pages: 300, current_page: 30,
  created_at: `2026-01-0${id}T00:00:00.000Z`, updated_at: `2026-02-0${id}T00:00:00.000Z`, ...patch });
const hero = () => screen.getByRole('heading', { level: 2, name: /^Book/ }).textContent;

test('shows custom goal, validates edits, and saves a new goal', async () => {
  const onSaveGoal = vi.fn().mockResolvedValue(undefined);
  render(<Dashboard {...props} readingGoal={30} onSaveGoal={onSaveGoal} />);
  fireEvent.click(screen.getByRole('button', { name: '0 of 30 books' }));
  const input = screen.getByLabelText('Yearly reading goal');
  fireEvent.change(input, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(onSaveGoal).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toBe('Enter a whole number from 1 to 1000');
  fireEvent.change(input, { target: { value: '42' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
  await waitFor(() => expect(onSaveGoal).toHaveBeenCalledWith(42));
  await waitFor(() => expect(screen.queryByLabelText('Yearly reading goal')).toBeNull());
});

test('a failed goal save keeps the dialog open and says why', async () => {
  render(<Dashboard {...props} onSaveGoal={vi.fn().mockRejectedValue(new Error('Server is away'))} />);
  fireEvent.click(screen.getByRole('button', { name: '0 of 12 books' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Server is away');
  expect(screen.getByLabelText('Yearly reading goal')).toBeTruthy();
});

test('the goal dialog renders at page level, so a transformed page container cannot trap it', () => {
  const { container } = render(<Dashboard {...props} readingGoal={30} />);
  fireEvent.click(screen.getByRole('button', { name: '0 of 30 books' }));
  expect(document.querySelector('.modal-box')).toBeTruthy();
  expect(container.querySelector('.modal-box')).toBeNull();
});

test('the goal counts every read this year, re-reads included, and the shelf opens Stats', () => {
  const onOpenStats = vi.fn();
  const books = [book(1, { status: 'finished', date_finished: `${year}-03-01`, past_reads: [
    { date_started: null, date_finished: `${year}-01-10`, rating: null },
    { date_started: null, date_finished: `${year - 1}-01-10`, rating: null }] })];
  render(<Dashboard {...props} books={books} onOpenStats={onOpenStats} />);
  expect(screen.getByRole('heading', { name: String(year) })).toBeTruthy();
  expect(screen.getByRole('button', { name: '2 of 12 books' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open stats' }));
  expect(onOpenStats).toHaveBeenCalled();
});

test('the hero is the book in progress that changed last, across server and local timestamp formats', () => {
  render(<Dashboard {...props} books={[
    book(1, { updated_at: '2026-03-01T08:00:00.000Z' }),
    book(2, { updated_at: '2026-03-01 09:00:00' }),
    book(3, { status: 'finished', updated_at: '2026-04-01 09:00:00' })]} />);
  expect(hero()).toBe('Book 2');
});

test('cover and title of the hero open the book page', () => {
  const onBookClick = vi.fn();
  const { container } = render(<Dashboard {...props} books={[book(1)]} onBookClick={onBookClick} />);
  fireEvent.click(screen.getByRole('button', { name: 'Book 1' }));
  fireEvent.click(container.querySelector('.hm-hero__cover')!);
  expect(onBookClick).toHaveBeenCalledTimes(2);
});

test('a page saved on the hero goes to that book, and finishing does too', async () => {
  const onSaveProgress = vi.fn().mockResolvedValue(undefined);
  const onFinishBook = vi.fn().mockResolvedValue(undefined);
  const newest = book(2, { current_page: 40 });
  const { rerender } = render(<Dashboard {...props} books={[book(1), newest]} onSaveProgress={onSaveProgress} onFinishBook={onFinishBook} />);
  fireEvent.click(screen.getByRole('button', { name: 'Page 40 of 300, edit' }));
  const input = screen.getByLabelText('Current page');
  fireEvent.change(input, { target: { value: '300' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(onSaveProgress).toHaveBeenCalledWith(newest, 300));
  const done = { ...newest, current_page: 300 };
  rerender(<Dashboard {...props} books={[book(1), done]} onSaveProgress={onSaveProgress} onFinishBook={onFinishBook} />);
  await waitFor(() => expect((screen.getByRole('button', { name: 'Mark as finished' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Mark as finished' }));
  await waitFor(() => expect(onFinishBook).toHaveBeenCalledWith(done));
});

test('the hero stays put while the screen is open, until that book stops being read', () => {
  const first = book(1), second = book(2);
  const { rerender } = render(<Dashboard {...props} books={[first, second]} />);
  expect(hero()).toBe('Book 2');
  rerender(<Dashboard {...props} books={[{ ...first, updated_at: '2026-05-01T00:00:00.000Z' }, second]} />);
  expect(hero()).toBe('Book 2');
  rerender(<Dashboard {...props} books={[first, { ...second, status: 'finished' }]} />);
  expect(hero()).toBe('Book 1');
});

test('other books in progress are rows that open the book, without null page maths', () => {
  const onBookClick = vi.fn();
  const counted = book(1, { current_page: 41, pages: 304 });
  render(<Dashboard {...props} onBookClick={onBookClick} books={[counted,
    book(2, { pages: null, current_page: 55 }), book(3, { pages: null, current_page: null }), book(4, { current_page: null }), book(5)]} />);
  expect(hero()).toBe('Book 5');
  const rows = screen.getByRole('list', { name: 'Also reading' });
  expect(within(rows).getAllByRole('button')).toHaveLength(4);
  expect(within(rows).getByText('41 of 304')).toBeTruthy();
  expect(within(rows).getByText('Page 55')).toBeTruthy();
  expect(rows.textContent).not.toMatch(/null|NaN|undefined/);
  fireEvent.click(within(rows).getByRole('button', { name: /Book 1/ }));
  expect(onBookClick).toHaveBeenCalledWith(counted);
});

test('a finished hero comes back to the top when the finish is undone', () => {
  const a = book(1), b = book(2);
  const { rerender } = render(<Dashboard {...props} books={[a, b]} />);
  expect(hero()).toBe('Book 2');
  rerender(<Dashboard {...props} books={[a, { ...b, status: 'finished' }]} />);
  expect(hero()).toBe('Book 1');
  rerender(<Dashboard {...props} books={[a, { ...b }]} />);
  expect(hero()).toBe('Book 2');
});

test('a hero with no page count has no slider', () => {
  render(<Dashboard {...props} books={[book(1, { pages: null, current_page: null })]} />);
  expect(screen.queryByRole('slider')).toBeNull();
});

test('up next lists planned books oldest first and its heading opens the planned library', () => {
  const onOpenLibrary = vi.fn(), onBookClick = vi.fn();
  const older = book(1, { status: 'planned' }), newer = book(2, { status: 'planned' });
  render(<Dashboard {...props} books={[newer, older, book(3)]} onOpenLibrary={onOpenLibrary} onBookClick={onBookClick} />);
  const items = within(screen.getByRole('list', { name: 'Up next' })).getAllByRole('button');
  expect(items.map(item => item.getAttribute('aria-label'))).toEqual(['Book 1, Author 1', 'Book 2, Author 2']);
  fireEvent.click(items[0]);
  expect(onBookClick).toHaveBeenCalledWith(older);
  fireEvent.click(screen.getByRole('button', { name: 'Up next' }));
  expect(onOpenLibrary).toHaveBeenCalledWith('planned');
});

test('with no books it offers to add the first one', () => {
  const onAddBook = vi.fn();
  render(<Dashboard {...props} onAddBook={onAddBook} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add your first book' }));
  expect(onAddBook).toHaveBeenCalled();
  expect(screen.queryByText('Pick your next book')).toBeNull();
});

test('with nothing in progress it asks to pick from up next', () => {
  render(<Dashboard {...props} books={[book(1, { status: 'planned' })]} />);
  expect(screen.getByText('Pick your next book')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add your first book' })).toBeNull();
});

test('with nothing in progress or planned it still offers a next step', () => {
  const onAddBook = vi.fn();
  render(<Dashboard {...props} onAddBook={onAddBook} books={[book(1, { status: 'finished' })]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add a book' }));
  expect(onAddBook).toHaveBeenCalled();
});

test('the account button opens the account sheet', () => {
  const onOpenAccount = vi.fn();
  render(<Dashboard {...props} onOpenAccount={onOpenAccount} />);
  fireEvent.click(screen.getByRole('button', { name: 'Account' }));
  expect(onOpenAccount).toHaveBeenCalled();
});

test('a touch that starts on the slider does not reach pull to refresh', () => {
  const pull = vi.fn();
  render(<div onTouchStart={pull}><Dashboard {...props} books={[book(1)]} /></div>);
  fireEvent.touchStart(screen.getByRole('slider'));
  expect(pull).not.toHaveBeenCalled();
  fireEvent.touchStart(screen.getByRole('button', { name: 'Book 1' }));
  expect(pull).toHaveBeenCalledTimes(1);
});

test('Home keeps rendering with an empty log and places the estimate below the slider', () => {
  vi.stubEnv('TZ', 'Europe/Madrid');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
  try {
    const { container } = render(<Dashboard {...props} books={[book(1, { pages: 105, current_page: 100, date_started: '2026-12-19' })]} log={[]} />);
    expect(screen.getByRole('heading', { name: 'Reading' })).toBeTruthy();
    const slider = screen.getByRole('slider');
    const estimate = screen.getByText('About 9 pages a day · finish tomorrow');
    expect(slider.compareDocumentPosition(estimate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.hm-hero__estimate')).toBe(estimate);
  } finally { cleanup(); vi.useRealTimers(); vi.unstubAllEnvs(); }
});
