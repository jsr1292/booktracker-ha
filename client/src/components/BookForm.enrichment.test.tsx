import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { BookResult } from '../api/bookLookup';

const completeBook = vi.hoisted(() => vi.fn());
vi.mock('../lib/bookSources', () => ({ completeBook }));
const lookupISBN = vi.hoisted(() => vi.fn());
vi.mock('../api/bookLookup', () => ({ lookupISBN }));
vi.mock('./TitleSearch', () => ({
  useBookSearch: () => ({ suggestions: [], searching: false, error: false, searched: false, search: vi.fn() }),
  TitleSearch: ({ value, onChange, onSelect }: { value: string; onChange: (v: string) => void; onSelect: (b: BookResult) => void }) => <>
    <input aria-label="Title" value={value} onChange={e => onChange(e.target.value)} />
    <button type="button" onClick={() => onSelect(pick('First'))}>Pick first</button>
    <button type="button" onClick={() => onSelect(pick('Second'))}>Pick second</button>
  </>,
}));
import BookForm from './BookForm';

const pick = (title: string): BookResult => ({ source: 'apple', key: null, title, author: 'Writer', pages: 100,
  genre: null, language: null, description: null, coverUrl: null, isbn: '9780306406157', series: null, seriesIndex: null });
const deferred = () => {
  let resolve!: (value: BookResult) => void;
  const promise = new Promise<BookResult>(r => { resolve = r; });
  return { promise, resolve };
};
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const more = () => fireEvent.click(screen.getByRole('button', { name: /More options/ }));

afterEach(() => { cleanup(); completeBook.mockReset(); });

test('a pick fills the form at once, and details without a value leave it alone', async () => {
  const pending = deferred(); completeBook.mockReturnValue(pending.promise);
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} />); more();
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  expect(value('Title')).toBe('First'); expect(value('Pages')).toBe('100'); expect(value('ISBN')).toBe('9780306406157');
  await act(async () => pending.resolve({ ...pick('First'), pages: null, isbn: null, language: 'Spanish' }));
  expect(value('Pages')).toBe('100'); expect(value('ISBN')).toBe('9780306406157'); expect(value('Language')).toBe('Spanish');
});

test('a second pick leaves nothing of the first one behind', async () => {
  completeBook.mockResolvedValueOnce({ ...pick('First'), pages: 300, genre: 'Fantasy', language: 'Spanish', description: 'About the first',
    coverUrl: 'https://example.com/first.jpg', series: 'First saga', seriesIndex: 1 })
    .mockResolvedValueOnce(pick('Second'));
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  await waitFor(() => expect(value('Pages')).toBe('300'));
  fireEvent.click(screen.getByRole('button', { name: 'Pick second' }));
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'Second', pages: 100,
    genre: null, language: null, description: null, cover_url: null, series: null, series_index: null })));
});

test('details never replace what was edited since the pick', async () => {
  const pending = deferred(); completeBook.mockReturnValue(pending.promise);
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm onSave={onSave} onCancel={vi.fn()} />); more();
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  for (const [label, typed] of [[/^Author/, 'My author'], ['Pages', '222'], ['Genre', 'My genre'], ['Language', 'Spanish'],
    ['ISBN', '9788490663196'], ['Series name', 'My series']] as const) fireEvent.change(screen.getByLabelText(label), { target: { value: typed } });
  await act(async () => pending.resolve({ ...pick('First'), key: '/works/OL1W', author: 'Other', pages: 300, genre: 'Fantasy', language: 'English',
    description: 'New description', coverUrl: 'https://example.com/cover.jpg', isbn: '9781234567897', series: 'Other series', seriesIndex: 2 }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'First', author: 'My author', pages: 222,
    genre: 'My genre', language: 'Spanish', isbn: '9788490663196', series: 'My series',
    description: 'New description', cover_url: 'https://example.com/cover.jpg', openlibrary_key: '/works/OL1W' })));
});

test('typing another title after a pick stops its details from arriving', async () => {
  const pending = deferred(); completeBook.mockReturnValue(pending.promise);
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Something else' } });
  await act(async () => pending.resolve({ ...pick('First'), key: '/works/OL1W', genre: 'Fantasy', coverUrl: 'https://example.com/first.jpg' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'Something else', openlibrary_key: null, genre: null, cover_url: null })));
});

test('a later pick wins even when the first completion arrives last', async () => {
  const first = deferred(), second = deferred();
  completeBook.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick second' }));
  await act(async () => second.resolve({ ...pick('Second'), pages: 220, genre: 'Fantasy' }));
  await act(async () => first.resolve({ ...pick('First'), pages: 999, genre: 'Wrong' }));
  expect(value('Title')).toBe('Second'); expect(value('Pages')).toBe('220'); expect(value('Genre')).toBe('Fantasy');
});

test('a pending completion cannot change a scan draft or a saved form', async () => {
  const pending = deferred(); completeBook.mockReturnValue(pending.promise);
  const onScan = vi.fn(), onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm onSave={onSave} onCancel={vi.fn()} onScan={onScan} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'First', pages: 100 })));
  await act(async () => pending.resolve({ ...pick('Wrong'), pages: 999, description: 'Late' }));
  expect(onScan).toHaveBeenCalledWith(expect.objectContaining({ title: 'First', pages: 100 }));
  expect(value('Pages')).toBe('100');
});

test('saving while completion is pending submits the picked values and freezes later enrichment', async () => {
  const pending = deferred(); completeBook.mockReturnValue(pending.promise);
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'First', pages: 100 })));
  await act(async () => pending.resolve({ ...pick('Wrong'), pages: 999, description: 'Late' }));
  expect(value('Pages')).toBe('100');
  expect(onSave).toHaveBeenCalledTimes(1);
});

test.each(['typed', 'picked'])('a slow ISBN lookup leaves a book %s meanwhile alone', async how => {
  const pending = deferred(); lookupISBN.mockReturnValue(pending.promise); completeBook.mockResolvedValue(pick('First'));
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} />); more();
  fireEvent.change(screen.getByLabelText('ISBN'), { target: { value: '9780306406157' } });
  fireEvent.click(screen.getByRole('button', { name: 'Fill from ISBN' }));
  if (how === 'picked') fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  else for (const [label, typed] of [['Title', 'My title'], [/^Author/, 'My author'], ['Pages', '222'], ['Genre', 'My genre'], ['Language', 'Spanish']] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: typed } });
  }
  await act(async () => pending.resolve({ ...pick('Looked up'), author: 'Other', pages: 300, genre: 'Fantasy', language: 'English' }));
  const seen = [value('Title'), (screen.getByLabelText(/^Author/) as HTMLInputElement).value, value('Pages'), value('Genre'), value('Language')];
  expect(seen).toEqual(how === 'picked' ? ['First', 'Writer', '100', '', ''] : ['My title', 'My author', '222', 'My genre', 'Spanish']);
});

test('a scan draft says which details were typed, not looked up', async () => {
  completeBook.mockResolvedValue({ ...pick('First'), genre: 'Fantasy', language: 'Spanish' });
  const onScan = vi.fn();
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} onScan={onScan} initialData={{ typed: ['language'] }} />);
  const typedAtScan = () => { fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' })); return onScan.mock.lastCall![0].typed; };
  expect(typedAtScan()).toEqual(['language']);
  fireEvent.click(screen.getByRole('button', { name: 'Pick first' }));
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('Pages'), { target: { value: '222' } });
  expect(typedAtScan()).toEqual(['pages']);
  more();
  lookupISBN.mockResolvedValue({ ...pick('First'), pages: 300 });
  fireEvent.click(screen.getByRole('button', { name: 'Fill from ISBN' }));
  await waitFor(() => expect(value('Pages')).toBe('300'));
  expect(typedAtScan()).toEqual([]);
});
