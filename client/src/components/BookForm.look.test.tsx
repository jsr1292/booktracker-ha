import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import BookForm from './BookForm';

afterEach(cleanup);

const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const change = (label: string | RegExp, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const scan = () => fireEvent.click(screen.getByRole('button', { name: 'Scan barcode' }));

test('the scan draft holds what was typed, and the form restores all of it', () => {
  const onScan = vi.fn();
  const view = render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} onScan={onScan} />);
  change(/^Title/, 'My title ');
  change(/^Author/, 'My author');
  change('Status', 'finished');
  change('Date Started', '2026-01-02');
  change(/^Date Finished/, '2026-02-03');
  change('Pages', '321');
  change('Rating', '4');
  change('Genre', 'Poetry');
  fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
  fireEvent.click(screen.getByRole('button', { name: /More options/ }));
  change('ISBN', '9780306406157');
  change('Series name', 'My saga');
  change('Book number in series', '2.5');
  change('Tags', 'one,two');
  change('Language', 'Spanish');
  change('Notes', 'A note');
  change('Status', 'reading');
  change('Current page', '12');
  scan();
  const draft = onScan.mock.calls[0][0];
  expect(draft).toMatchObject({
    title: 'My title ', author: 'My author', status: 'reading', date_started: '2026-01-02', date_finished: '2026-02-03',
    pages: 321, current_page: 12, rating: 4, genre: 'Poetry', format: 'audio', isbn: '9780306406157',
    series: 'My saga', series_index: 2.5, tags: ['one', 'two'], language: 'Spanish', notes: 'A note',
  });
  view.unmount();

  const again = vi.fn();
  render(<BookForm initialData={draft} onSave={vi.fn()} onCancel={vi.fn()} onScan={again} />);
  expect(value(/^Title/)).toBe('My title ');
  expect(value('Current page')).toBe('12');
  scan();
  expect(again.mock.calls[0][0]).toEqual(draft);
});

test('a cleared start date and a series the user typed stay that way after restoring', () => {
  const onScan = vi.fn();
  const view = render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} onScan={onScan} />);
  change('Date Started', '');
  fireEvent.click(screen.getByRole('button', { name: /More options/ }));
  change('Series name', 'Mine');
  scan();
  const draft = onScan.mock.calls[0][0];
  view.unmount();
  render(<BookForm initialData={draft} onSave={vi.fn()} onCancel={vi.fn()} />);
  expect(value('Date Started')).toBe('');
  expect(draft.seriesEdited).toBe(true);
});

test('there is one action at the bottom, and no emoji in the status choices', () => {
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  expect([...(screen.getByLabelText('Status') as HTMLSelectElement).options].map(o => o.text))
    .toEqual(['Reading', 'Planned', 'Finished', 'Abandoned']);
});

test('errors are tied to their fields and the first invalid one is focused', () => {
  render(<BookForm onSave={vi.fn()} onCancel={vi.fn()} />);
  change(/^Title/, 'Something');
  fireEvent.click(screen.getByRole('button', { name: 'Add Book' }));
  const author = screen.getByLabelText(/^Author/);
  expect(document.activeElement).toBe(author);
  expect(author.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(author.getAttribute('aria-describedby')!)!.textContent).toBe('Required');
  expect(screen.getByLabelText(/^Title/).getAttribute('aria-invalid')).toBeNull();
});
