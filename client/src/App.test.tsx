import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Book } from './types';
import type { SyncStatus } from './lib/sync';
import { localDateISO } from './lib/utils';

const mocks = vi.hoisted(() => ({
  getBooks: vi.fn(), getStats: vi.fn(), updateBook: vi.fn(), lookupISBN: vi.fn(), searchBooks: vi.fn(), createBook: vi.fn(),
  dashboard: {} as {
    books: Book[];
    onSaveProgress: (b: Book, page: number | null) => Promise<void>;
    onFinishBook: (b: Book) => Promise<void>;
    onBookClick: (b: Book) => void;
  },
  syncListeners: new Set<(status: SyncStatus) => void>(),
  loggedIn: true,
}));
vi.mock('./lib/db', () => ({ ...mocks, deleteBook: vi.fn(), exportBooks: vi.fn(), importBooks: vi.fn() }));
vi.mock('./api/bookLookup', async original => ({ ...await original<object>(), lookupISBN: mocks.lookupISBN, searchBooks: mocks.searchBooks }));
vi.mock('./lib/bookSources', () => ({ completeBook: async (book: object) => book }));
vi.mock('./lib/sync', () => ({
  fullSync: vi.fn().mockResolvedValue(undefined), startAutoSync: vi.fn(), stopAutoSync: vi.fn(), onBookChange: vi.fn(),
  getSyncStatus: () => ({ state: 'idle', lastSyncedAt: null, errorMessage: null }),
  subscribeSyncStatus: (listener: (status: SyncStatus) => void) => { mocks.syncListeners.add(listener); return () => mocks.syncListeners.delete(listener); },
}));
vi.mock('./lib/auth', () => ({ isLoggedIn: () => mocks.loggedIn, getUsername: () => 'Juan', logout: vi.fn(), setOnAuthExpired: vi.fn(), changePassword: vi.fn() }));
vi.mock('./lib/settings', () => ({ getReadingGoal: async () => 12, setReadingGoal: vi.fn() }));
vi.mock('./components/Dashboard', () => ({ default: (props: typeof mocks.dashboard) => {
  mocks.dashboard = props;
  return <button onClick={() => props.onBookClick(props.books[0])}>Open book</button>;
} }));
vi.mock('./components/AuthScreen', () => ({ default: ({ onAuthenticated }: { onAuthenticated: () => void }) => <button onClick={onAuthenticated}>Sign in</button> }));
vi.mock('./components/BarcodeScanner', () => ({ default: ({ onClose, onDetected }: { onClose: () => void; onDetected: (isbn: string) => void }) => <><button onClick={onClose}>Cancel scan</button><button onClick={() => onDetected('9780141439587')}>Detect</button></> }));
vi.mock('./lib/openLibrary', () => ({ resolveAuthorKey: async () => null, fetchWorkDetails: async () => ({}) }));
import App from './App';

let books: Book[];
beforeEach(() => {
  vi.clearAllMocks();
  mocks.loggedIn = true;
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  books = [{ id: 1, title: 'The shelf', author: 'Writer', status: 'reading', current_page: 23, pages: 200,
    date_finished: '2025-03-04', created_at: '', updated_at: '' }];
  mocks.getBooks.mockImplementation(async () => books);
  mocks.getStats.mockResolvedValue({ achievements: [] });
  mocks.updateBook.mockImplementation(async (id: number, patch: Partial<Book>) => {
    books = books.map(b => b.id === id ? { ...b, ...patch } : b);
    return books.find(b => b.id === id);
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function openApp() { render(<App />); await screen.findByRole('button', { name: 'Open book' }); }

test('saveProgress refreshes the book; the latest toast replaces the previous one and Undo restores its value', async () => {
  await openApp();
  await act(() => mocks.dashboard.onSaveProgress(mocks.dashboard.books[0], 80));
  expect(mocks.updateBook).toHaveBeenLastCalledWith(1, { current_page: 80 });
  expect(mocks.dashboard.books[0].current_page).toBe(80);
  await act(() => mocks.dashboard.onSaveProgress(mocks.dashboard.books[0], 90));
  expect(screen.queryByText('Page 80')).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(mocks.dashboard.books[0].current_page).toBe(80));
});

test('clearing progress can be undone back to the exact previous value', async () => {
  books[0].current_page = null;
  await openApp();
  await act(() => mocks.dashboard.onSaveProgress(mocks.dashboard.books[0], 20));
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(mocks.updateBook).toHaveBeenLastCalledWith(1, { current_page: null }));
  await act(() => mocks.dashboard.onSaveProgress(mocks.dashboard.books[0], null));
  expect(screen.getByText('Progress cleared')).toBeTruthy();
});

test('finishBook refreshes books and stats, and Undo restores status, date and current page exactly', async () => {
  books[0].status = 'abandoned';
  await openApp();
  const before = { ...books[0] };
  const statCalls = mocks.getStats.mock.calls.length;
  await act(() => mocks.dashboard.onFinishBook(mocks.dashboard.books[0]));
  expect(mocks.updateBook).toHaveBeenLastCalledWith(1, { status: 'finished', date_finished: localDateISO() });
  expect(screen.getByText('Finished The shelf')).toBeTruthy();
  expect(mocks.getStats.mock.calls.length).toBeGreaterThan(statCalls);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(mocks.updateBook).toHaveBeenLastCalledWith(1, {
    status: before.status, date_finished: before.date_finished, current_page: before.current_page,
  }));
  await waitFor(() => expect(mocks.dashboard.books[0]).toEqual(before));
});

test('a failed save rejects to PageProgress and leaves the book unchanged', async () => {
  await openApp();
  mocks.updateBook.mockRejectedValueOnce(new Error('Offline save failed'));
  await act(async () => { await expect(mocks.dashboard.onSaveProgress(mocks.dashboard.books[0], 80)).rejects.toThrow('Offline save failed'); });
  expect(mocks.dashboard.books[0].current_page).toBe(23);
  // PageProgress shows the reason itself, so there is no second, app-level toast.
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('the dock + opens Add book, and cancelling a scan reopens the form', async () => {
  await openApp();
  const add = screen.getByTitle('Add book');
  expect(add.closest('.tab-dock')).toBeTruthy();
  fireEvent.click(add);
  expect(await screen.findByPlaceholderText('Start typing a book title...')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add Book' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Author *'), { target: { value: 'Jane Austen' } });
  fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
  expect(screen.queryByPlaceholderText('Start typing a book title...')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel scan' }));
  expect(await screen.findByPlaceholderText('Start typing a book title...')).toBeTruthy();
  expect(screen.getByDisplayValue('Jane Austen')).toBeTruthy();
});

test.each([
  ['a book the scan finds', { title: 'Emma', author: 'Jane Austen', pages: 474, key: '/works/OL1W' }, 'Emma'],
  ['a barcode that is not found', null, 'Typed title'],
])('typed details survive %s', async (_name, result, title) => {
  mocks.lookupISBN.mockResolvedValue(result);
  await openApp();
  fireEvent.click(screen.getByTitle('Add book'));
  fireEvent.change(await screen.findByPlaceholderText('Start typing a book title...'), { target: { value: 'Typed title' } });
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'planned' } });
  fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Detect' }));
  expect(await screen.findByDisplayValue(title)).toBeTruthy();
  expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('planned');
});

test('a scanned book takes nothing from the one picked before it, and keeps what was typed', async () => {
  mocks.searchBooks.mockResolvedValue([{ source: 'apple', title: 'Emma', author: 'Jane Austen', pages: 474, genre: 'Romance', language: 'English',
    description: 'About Emma', coverUrl: 'https://is1-ssl.mzstatic.com/emma/600x600bb.jpg#apple=es/12', isbn: null, key: '/works/OL1W', series: 'Emmas', seriesIndex: 1 }]);
  mocks.lookupISBN.mockResolvedValue({ source: 'bne', title: 'Maite', author: 'Fernando Aramburu', pages: null, genre: null, language: null,
    description: null, coverUrl: null, isbn: '9780141439587', key: null, series: null, seriesIndex: null });
  mocks.createBook.mockResolvedValue(books[0]);
  await openApp();
  fireEvent.click(screen.getByTitle('Add book'));
  fireEvent.change(await screen.findByPlaceholderText('Start typing a book title...'), { target: { value: 'emma' } });
  fireEvent.mouseDown(await screen.findByRole('button', { name: /Jane Austen/ }));
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'planned' } });
  fireEvent.change(screen.getByLabelText('Pages'), { target: { value: '222' } });
  fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Detect' }));
  await screen.findByDisplayValue('Maite');
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(mocks.createBook).toHaveBeenCalledWith(expect.objectContaining({ title: 'Maite', author: 'Fernando Aramburu',
    status: 'planned', pages: 222, genre: null, language: null, description: null, cover_url: null, openlibrary_key: null, series: null, series_index: null })));
});

test('a second scan takes nothing from the first, not even in place of something typed', async () => {
  const book = { author: 'Writer', genre: null, language: null, description: null, coverUrl: null, isbn: '9780141439587', key: null };
  mocks.lookupISBN.mockResolvedValueOnce({ ...book, title: 'First', pages: 474 }).mockResolvedValueOnce({ ...book, title: 'Second', pages: null });
  await openApp();
  fireEvent.click(screen.getByTitle('Add book'));
  fireEvent.change(await screen.findByLabelText('Pages'), { target: { value: '222' } });
  for (const [title, pages] of [['First', '474'], ['Second', '']]) {
    fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Detect' }));
    await screen.findByDisplayValue(title);
    expect((screen.getByLabelText('Pages') as HTMLInputElement).value).toBe(pages);
  }
});

test('a genre typed and cleared does not hold on to the genre of the first of two scans', async () => {
  const book = { author: 'Writer', pages: null, language: null, description: null, coverUrl: null, isbn: '9780141439587', key: null };
  mocks.lookupISBN.mockResolvedValueOnce({ ...book, title: 'First', genre: 'Fantasy' }).mockResolvedValueOnce({ ...book, title: 'Second', genre: 'History' });
  await openApp();
  fireEvent.click(screen.getByTitle('Add book'));
  for (const genre of ['Mystery', '']) fireEvent.change(await screen.findByLabelText('Genre'), { target: { value: genre } });
  for (const [title, genre] of [['First', 'Fantasy'], ['Second', 'History']]) {
    fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Detect' }));
    await screen.findByDisplayValue(title);
    expect((screen.getByLabelText('Genre') as HTMLInputElement).value).toBe(genre);
  }
});

test('a book removed by sync closes its full page', async () => {
  await openApp();
  fireEvent.click(screen.getByRole('button', { name: 'Open book' }));
  expect(await screen.findByRole('dialog', { name: 'The shelf' })).toBeTruthy();
  books = [];
  await act(async () => { mocks.syncListeners.forEach(tell => tell({ state: 'idle', lastSyncedAt: Date.now(), errorMessage: null })); });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'The shelf' })).toBeNull());
});

test('editing keeps the book page open underneath and shows the saved change', async () => {
  await openApp();
  fireEvent.click(screen.getByRole('button', { name: 'Open book' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Book options' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await screen.findByRole('dialog', { name: 'Edit book' });
  fireEvent.change(screen.getByDisplayValue('The shelf'), { target: { value: 'The new shelf' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit book' })).toBeNull());
  expect(screen.getByRole('dialog', { name: 'The new shelf' })).toBeTruthy();
});

test('Back closes an untouched form, and asks before dropping typed text', async () => {
  await openApp();
  const back = () => act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: { overlay: 0 } })); });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByTitle('Add book'));
  await screen.findByRole('dialog', { name: 'Add book' });
  await back();
  expect(screen.queryByRole('dialog', { name: 'Add book' })).toBeNull();
  expect(confirm).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTitle('Add book'));
  const title = within(await screen.findByRole('dialog', { name: 'Add book' })).getAllByRole('textbox')[0];
  fireEvent.change(title, { target: { value: 'Emma' } });
  await back();
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByDisplayValue('Emma')).toBeTruthy();
  confirm.mockReturnValue(true);
  await back();
  expect(screen.queryByRole('dialog', { name: 'Add book' })).toBeNull();
});

test('while the first books load, each screen shows a placeholder instead of saying there are none', async () => {
  let arrive = () => {};
  mocks.getBooks.mockImplementation(() => new Promise(resolve => { arrive = () => resolve(books); }));
  render(<App />);
  const nav = await screen.findByRole('navigation');
  for (const [tab, title] of [['Library', 'Library'], ['Stats', 'Stats'], ['Home', 'Reading']]) {
    fireEvent.click(within(nav).getByRole('button', { name: tab }));
    expect((await screen.findByRole('heading', { name: title })).closest('[aria-busy="true"]')).toBeTruthy();
  }
  expect(screen.queryByRole('button', { name: 'Open book' })).toBeNull();
  await act(async () => arrive());
  expect(screen.getByRole('button', { name: 'Open book' })).toBeTruthy();
});

test('signing in shows the placeholder until the books have synced', async () => {
  mocks.loggedIn = false;
  const shelf = books;
  books = [];
  render(<App />);
  const signIn = await screen.findByRole('button', { name: 'Sign in' });
  await act(async () => {});
  let arrive = () => {};
  mocks.getBooks.mockImplementation(() => new Promise(resolve => { arrive = () => resolve(shelf); }));
  await act(async () => { fireEvent.click(signIn); });
  expect(screen.getByRole('heading', { name: 'Reading' }).closest('[aria-busy="true"]')).toBeTruthy();
  await act(async () => arrive());
  expect(screen.getByRole('button', { name: 'Open book' })).toBeTruthy();
});

test('Back still asks about typed text after a trip to the scanner, but not about a scan alone', async () => {
  mocks.lookupISBN.mockResolvedValue({ title: 'Emma', author: 'Jane Austen', key: '/works/OL1W' });
  await openApp();
  const back = () => act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: { overlay: 0 } })); });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByTitle('Add book'));
  fireEvent.click(await screen.findByRole('button', { name: 'Scan barcode' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Detect' }));
  await screen.findByDisplayValue('Emma');
  await back();
  expect(confirm).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTitle('Add book'));
  fireEvent.change(await screen.findByLabelText('Author *'), { target: { value: 'Jane Austen' } });
  fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel scan' }));
  await screen.findByDisplayValue('Jane Austen');
  await back();
  expect(confirm).toHaveBeenCalledOnce();

  // The next form starts clean.
  fireEvent.click(screen.getByTitle('Add book'));
  await screen.findByRole('dialog', { name: 'Add book' });
  await back();
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog', { name: 'Add book' })).toBeNull();
});

test('a book tapped while another slides away stays open', async () => {
  books = [...books, { ...books[0], id: 2, title: 'The other' }];
  await openApp();
  fireEvent.click(screen.getByRole('button', { name: 'Open book' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'The shelf' })).getByRole('button', { name: 'Back' }));
  act(() => mocks.dashboard.onBookClick(books[1]));
  await act(() => new Promise(resolve => setTimeout(resolve, 350)));
  expect(screen.getByRole('dialog', { name: 'The other' })).toBeTruthy();
});

test('a saved page shows at once, without waiting for the refresh, and Undo of a finish keeps it', async () => {
  await openApp();
  let refresh = () => {};
  mocks.getBooks.mockImplementation(() => new Promise(resolve => { refresh = () => resolve(books); }));
  await act(async () => { await Promise.race([mocks.dashboard.onSaveProgress(mocks.dashboard.books[0], 160), new Promise(resolve => setTimeout(resolve, 200))]); });
  expect(mocks.dashboard.books[0].current_page).toBe(160);
  expect(screen.getByText('Page 160')).toBeTruthy();
  await act(async () => { await mocks.dashboard.onFinishBook(mocks.dashboard.books[0]); });
  await act(async () => { fireEvent.click(within(screen.getByText('Finished The shelf').parentElement!).getByRole('button', { name: 'Undo' })); });
  expect(mocks.updateBook).toHaveBeenLastCalledWith(1, { status: 'reading', date_finished: '2025-03-04', current_page: 160 });
  await act(async () => refresh());
  expect(mocks.dashboard.books[0]).toMatchObject({ current_page: 160, status: 'reading' });
});
