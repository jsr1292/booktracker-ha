import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { lookupBne } from './bne';

const fetchMock = vi.fn();
const field = (tag: string, code: string, value: string) => `<m:datafield tag="${tag}"><m:subfield code="${code}">${value}</m:subfield></m:datafield>`;
const record = (isbn: string, title = 'Reina roja :', code = 'a', pages = '646 p.') => `<m:record>${field('020', code, isbn)}${field('245', 'a', title)}${field('100', 'a', 'Gómez-Jurado, Juan')}${field('300', 'a', pages)}<m:controlfield tag="008">${' '.repeat(35)}spa  </m:controlfield></m:record>`;
const xml = (records: string) => `<searchRetrieveResponse xmlns:m="http://www.loc.gov/MARC21/slim"><records>${records}</records></searchRetrieveResponse>`;
const answer = (body: string) => ({ ok: true, text: async () => body });
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('uses SRU and selects the matching 020 a, never the cancelled 020 z', async () => {
  fetchMock.mockResolvedValue(answer(xml(record('9780306406157', 'Wrong', 'z') + record('9781234567897', 'Other') + record('9780306406157 (rústica)'))));
  expect(await lookupBne('978-0-306-40615-7')).toEqual({ title: 'Reina roja', author: 'Juan Gómez-Jurado', pages: 646, language: 'Spanish' });
  const url = new URL(String(fetchMock.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe('https://catalogo.bne.es/view/sru/34BNE_INST');
  expect(Object.fromEntries(url.searchParams)).toEqual({ version: '1.2', operation: 'searchRetrieve', recordSchema: 'marcxml', maximumRecords: '5', query: 'alma.isbn=9780306406157' });
});

test.each([['0306406152', '9780306406157'], ['9780306406157', '0306406152']])('matches ISBN %s against %s', async (query, stored) => {
  fetchMock.mockResolvedValue(answer(xml(record(stored))));
  expect((await lookupBne(query))?.title).toBe('Reina roja');
});

test.each([' /', '.', ' :'])('removes the title terminator %s and reads Spanish page counts', async suffix => {
  fetchMock.mockResolvedValue(answer(xml(record('0306406152', `Reina roja${suffix}`, 'a', '566 páginas'))));
  expect(await lookupBne('0306406152')).toMatchObject({ title: 'Reina roja', pages: 566 });
});

test('returns null for no matching record, a cancelled ISBN or a missing title', async () => {
  for (const records of ['', record('9781234567897'), record('0306406152', 'Cancelled', 'z'), record('0306406152', '')]) {
    fetchMock.mockResolvedValue(answer(xml(records)));
    expect(await lookupBne('0306406152')).toBeNull();
  }
});

test('missing author, pages and language do not invent values', async () => {
  fetchMock.mockResolvedValue(answer(xml(`<m:record>${field('020', 'a', '0306406152')}${field('245', 'a', 'Book')}</m:record>`)));
  expect(await lookupBne('0306406152')).toEqual({ title: 'Book', author: '', pages: null, language: null });
});

test('HTTP errors, invalid XML and SRU diagnostics are failures', async () => {
  fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
  await expect(lookupBne('0306406152')).rejects.toThrow();
  for (const body of ['<broken', '<diagnostics><diagnostic>unavailable</diagnostic></diagnostics>']) {
    fetchMock.mockResolvedValue(answer(body));
    await expect(lookupBne('0306406152')).rejects.toThrow();
  }
});

test('times out at five seconds', async () => {
  vi.useFakeTimers(); fetchMock.mockReturnValue(new Promise(() => {}));
  const checked = expect(lookupBne('0306406152')).rejects.toThrow(/timeout/i);
  await vi.advanceTimersByTimeAsync(5000); await checked;
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
});
