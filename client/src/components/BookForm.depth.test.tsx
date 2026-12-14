import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('../api/bookLookup', () => ({ lookupISBN: lookup }));
vi.mock('./TitleSearch', () => ({
  useBookSearch: () => ({ suggestions: [], searching: false, search: vi.fn() }),
  TitleSearch: ({ value, onChange }: { value: string; onChange: (value: string) => void }) =>
    <input value={value} onChange={e => onChange(e.target.value)} />,
}));

import BookForm from './BookForm';

afterEach(cleanup);

const initialData = { title: 'Book', author: 'Writer' };
const openMore = () => fireEvent.click(screen.getByRole('button', { name: /More options/ }));
const tagInput = () => screen.getByLabelText('Tags') as HTMLInputElement;
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));

test('tags are added with Enter and comma, deduped, and removable', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm initialData={initialData} onSave={onSave} onCancel={vi.fn()} />);
  openMore();
  fireEvent.change(tagInput(), { target: { value: 'Sci-Fi' } });
  fireEvent.keyDown(tagInput(), { key: 'Enter' });
  fireEvent.change(tagInput(), { target: { value: 'sci-fi' } }); // duplicate, different case
  fireEvent.keyDown(tagInput(), { key: 'Enter' });
  fireEvent.change(tagInput(), { target: { value: 'favourite,' } });
  expect(screen.getByText('sci-fi')).toBeTruthy();
  expect(screen.getAllByText('sci-fi')).toHaveLength(1);
  expect(screen.getByText('favourite')).toBeTruthy();
  expect(tagInput().value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag sci-fi' }));
  expect(screen.queryByText('sci-fi')).toBeNull();
  submit();
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ tags: ['favourite'] })));
});

test('Enter in the tag field does not submit the form', () => {
  const onSave = vi.fn();
  render(<BookForm initialData={initialData} onSave={onSave} onCancel={vi.fn()} />);
  openMore();
  fireEvent.change(tagInput(), { target: { value: 'x' } });
  fireEvent.keyDown(tagInput(), { key: 'Enter' });
  expect(onSave).not.toHaveBeenCalled();
});

test('tags already used in the library are suggested and filter by what is typed', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm initialData={initialData} tagSuggestions={['classics', 'cozy', 'space']} onSave={onSave} onCancel={vi.fn()} />);
  openMore();
  fireEvent.change(tagInput(), { target: { value: 'co' } });
  expect(screen.queryByRole('button', { name: '+ space' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '+ cozy' }));
  expect(screen.getByRole('button', { name: 'Remove tag cozy' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '+ cozy' })).toBeNull();
  submit();
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ tags: ['cozy'] })));
});

test('format toggles on tap and clears when tapped again', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm initialData={initialData} onSave={onSave} onCancel={vi.fn()} />);
  const ebook = screen.getByRole('button', { name: 'Ebook' });
  expect(ebook.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(ebook);
  expect(ebook.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
  expect(ebook.getAttribute('aria-pressed')).toBe('false');
  submit();
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ format: 'audio' })));
  fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
  expect(screen.getByRole('button', { name: 'Audio' }).getAttribute('aria-pressed')).toBe('false');
  submit();
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ format: null })));
});

test('series name and number are saved, number is dropped without a name', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm initialData={initialData} onSave={onSave} onCancel={vi.fn()} />);
  openMore();
  fireEvent.change(screen.getByLabelText('Book number in series'), { target: { value: '1.5' } });
  submit();
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ series: null, series_index: null })));
  fireEvent.change(screen.getByLabelText('Series name'), { target: { value: 'Dune Chronicles' } });
  submit();
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ series: 'Dune Chronicles', series_index: 1.5 })));
});

test('ISBN lookup pre-fills series only when the user has not typed one', async () => {
  const result = { key: '/works/OL2W', title: 'T', author: 'A', pages: 100, coverUrl: null, language: null, genre: null, description: null, isbn: '9780306406157', series: 'Discworld', seriesIndex: 3 };
  lookup.mockResolvedValue(result);
  const first = render(<BookForm initialData={initialData} onSave={vi.fn()} onCancel={vi.fn()} />);
  openMore();
  fireEvent.change(screen.getByLabelText('ISBN'), { target: { value: '9780306406157' } });
  fireEvent.click(screen.getByRole('button', { name: 'Fill from ISBN' }));
  await waitFor(() => expect((screen.getByLabelText('Series name') as HTMLInputElement).value).toBe('Discworld'));
  expect((screen.getByLabelText('Book number in series') as HTMLInputElement).value).toBe('3');
  first.unmount();

  render(<BookForm initialData={initialData} onSave={vi.fn()} onCancel={vi.fn()} />);
  openMore();
  fireEvent.change(screen.getByLabelText('Series name'), { target: { value: 'My own' } });
  fireEvent.change(screen.getByLabelText('ISBN'), { target: { value: '9780306406157' } });
  fireEvent.click(screen.getByRole('button', { name: 'Fill from ISBN' }));
  await waitFor(() => expect(lookup).toHaveBeenCalledTimes(2));
  await waitFor(() => expect((screen.getByLabelText('ISBN') as HTMLInputElement).value).toBe('9780306406157'));
  expect((screen.getByLabelText('Series name') as HTMLInputElement).value).toBe('My own');
});


test.each(['fantasy, sci-fi, classics, favourites', 'fantasy, sci-fi, classics, favourites, adventure'])('pasting a comma-separated tag list preserves every tag: %s', async pasted => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const user = userEvent.setup();
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<BookForm initialData={initialData} onSave={onSave} onCancel={vi.fn()} />);
  openMore();
  // jsdom does not enforce maxLength on paste, so also check the browser constraint.
  expect(tagInput().hasAttribute('maxlength')).toBe(false);
  await user.click(tagInput());
  await user.paste(pasted);
  await user.keyboard('{Enter}');
  submit();
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ tags: pasted.split(', ') })));
});


test.each(['reading', 'finished'] as const)('new %s books default to the local calendar day in Madrid', async status => {
  vi.stubEnv('TZ', 'Europe/Madrid');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T23:30:00Z'));
  try {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<BookForm initialData={{ ...initialData, status }} onSave={onSave} onCancel={vi.fn()} />);
    submit();
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining(
      status === 'reading' ? { date_started: '2026-12-14' } : { date_finished: '2026-12-14' }
    )));
  } finally { vi.useRealTimers(); vi.unstubAllEnvs(); }
});
