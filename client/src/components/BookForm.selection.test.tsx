import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import * as openLibrary from '../lib/openLibrary';

// Details for a pick come through completeBook; here it answers with whatever fetchWorkDetails is told to.
vi.mock('../lib/bookSources', () => ({ completeBook: async (picked: any) => ({ ...picked, ...await openLibrary.fetchWorkDetails(picked.key) }) }));

vi.mock('./TitleSearch', () => ({
  useBookSearch: () => ({ suggestions: [], searching: false, error: false, searched: false, search: vi.fn() }),
  TitleSearch: ({ value, onChange, onSelect }: { value: string; onChange: (v: string) => void; onSelect: (b: unknown) => void }) => (
    <>
      <input aria-label="title" value={value} onChange={e => onChange(e.target.value)} />
      <button type="button" onClick={() => onSelect({ key: '/works/OL1W', title: 'First', author: 'Writer', pages: null, genre: null, coverUrl: null, isbn: null, description: null, language: null })}>pick</button>
    </>
  ),
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test('details for a picked book do not land on a title typed afterwards', async () => {
  let resolve!: (v: openLibrary.OLWorkDetails) => void;
  vi.spyOn(openLibrary, 'fetchWorkDetails').mockImplementation(() => new Promise(r => { resolve = r; }));
  const { default: BookForm } = await import('./BookForm');
  render(<BookForm onSave={vi.fn().mockResolvedValue(undefined)} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'pick' }));
  fireEvent.change(screen.getByLabelText('title'), { target: { value: 'A different book' } });
  await act(async () => { resolve({ genre: 'Fantasy', description: 'Wrong book' }); });
  expect((screen.getByPlaceholderText('e.g. Fiction, Science') as HTMLInputElement).value).toBe('');
});

test('picking a work saves its key and clears a previous ISBN', async () => {
  vi.spyOn(openLibrary, 'fetchWorkDetails').mockResolvedValue({ genre: null, description: null });
  const { default: BookForm } = await import('./BookForm');
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm initialData={{ isbn: '9780306406157' }} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'pick' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await act(async () => {});
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ openlibrary_key: '/works/OL1W', isbn: null }));
});

test('typing a different title drops the picked book\'s Open Library ID', async () => {
  vi.spyOn(openLibrary, 'fetchWorkDetails').mockResolvedValue({ genre: null, description: null });
  const onSave = vi.fn().mockResolvedValue(undefined);
  const { default: BookForm } = await import('./BookForm');
  render(<BookForm onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'pick' }));
  fireEvent.change(screen.getByLabelText('title'), { target: { value: 'A different book' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(onSave.mock.calls[0][0].openlibrary_key).toBeNull();
});


test('new selections replace or clear auto-filled series but preserve user edits', async () => {
  vi.spyOn(openLibrary, 'fetchWorkDetails')
    .mockResolvedValueOnce({ genre: null, description: null, series: 'First saga', seriesIndex: 1 })
    .mockResolvedValueOnce({ genre: null, description: null, series: 'Second saga', seriesIndex: 2 })
    .mockResolvedValue({ genre: null, description: null });
  const { default: BookForm } = await import('./BookForm');
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /More options/ }));
  const series = screen.getByLabelText('Series name') as HTMLInputElement;
  const index = screen.getByLabelText('Book number in series') as HTMLInputElement;
  const pick = () => fireEvent.click(screen.getByRole('button', { name: 'pick' }));
  pick();
  await waitFor(() => expect(series.value).toBe('First saga'));
  pick();
  await waitFor(() => expect(series.value).toBe('Second saga'));
  expect(index.value).toBe('2');
  pick();
  await waitFor(() => expect(series.value).toBe(''));
  expect(index.value).toBe('');
  fireEvent.change(series, { target: { value: 'My saga' } });
  pick();
  await act(async () => {});
  expect(series.value).toBe('My saga');
});

test('editing a book with a deliberately cleared series never refills it from its work', async () => {
  vi.spyOn(openLibrary, 'fetchWorkDetails').mockResolvedValue({ genre: 'Fantasy', description: 'Details', series: 'Cleared saga', seriesIndex: 2 });
  const { default: BookForm } = await import('./BookForm');
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm book={{ id: 1, title: 'Book', author: 'Writer', status: 'reading', created_at: '', updated_at: '',
    openlibrary_key: '/works/OL1W', series: null, series_index: null }} onSave={onSave} onCancel={vi.fn()} />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /More options/ }));
  expect((screen.getByLabelText('Series name') as HTMLInputElement).value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ series: null, series_index: null })));
});

test('scan-provided edition series survives unrelated work-detail enrichment', async () => {
  vi.spyOn(openLibrary, 'fetchWorkDetails').mockResolvedValue({ genre: 'Fantasy', description: 'Details' });
  const { default: BookForm } = await import('./BookForm');
  render(<BookForm initialData={{ title: 'Book', author: 'Writer', openlibrary_key: '/works/OL1W', series: 'Edition saga', series_index: 3 }} onSave={vi.fn()} onCancel={vi.fn()} />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /More options/ }));
  expect((screen.getByLabelText('Series name') as HTMLInputElement).value).toBe('Edition saga');
  expect((screen.getByLabelText('Book number in series') as HTMLInputElement).value).toBe('3');
});
