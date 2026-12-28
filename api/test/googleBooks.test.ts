import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleBooks, parseVolume, sameIsbn } from '../src/shared/googleBooks.js';

const volume = (more: Record<string, unknown> = {}) => ({
  volumeInfo: { title: '<b>Example</b>', authors: ['A. Writer'], pageCount: 123,
    description: 'A <em>story</em>', language: 'en', categories: ['Fiction'],
    imageLinks: { thumbnail: 'http://books.google.com/cover.jpg' },
    industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780306406157' }], ...more },
});

test('ISBN-10 and ISBN-13 for one edition match in either order', () => {
  assert.equal(sameIsbn('0306406152', '9780306406157'), true);
  assert.equal(sameIsbn('9780306406157', '0-306-40615-2'), true);
  assert.equal(sameIsbn('0306406152', '9780306406158'), false);
});

test('parseVolume sanitizes text and cover and retains absent fields as null', () => {
  assert.deepEqual(parseVolume(volume()), { title: 'Example', author: 'A. Writer', pages: 123,
    description: 'A story', language: 'en', categories: ['Fiction'],
    coverUrl: 'https://books.google.com/cover.jpg', isbn: '9780306406157' });
  const missing = parseVolume(volume({ pageCount: undefined, language: undefined, imageLinks: undefined }));
  assert.equal(missing?.pages, null);
  assert.equal(missing?.language, null);
  assert.equal(parseVolume(volume({ language: 'pt-BR' }))?.language, 'pt');
  assert.equal(parseVolume(volume({ language: 'english' }))?.language, null);
  assert.equal(missing?.coverUrl, null);
  assert.equal(parseVolume(volume({ authors: [] })), null);
  assert.equal(parseVolume(volume({ title: '' })), null);
});

test('byIsbn checks identifiers and caches a successful identical request', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async input => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('q'), 'isbn:0306406152');
    return new Response(JSON.stringify({ items: [volume({ industryIdentifiers: [{ identifier: '9781111111111' }] }), volume()] }), { status: 200 });
  };
  const google = createGoogleBooks({ key: 'secret', country: 'es', fetch: fakeFetch });
  assert.equal((await google.byIsbn('0306406152'))?.title, 'Example');
  assert.equal((await google.byIsbn('0306406152'))?.title, 'Example');
  assert.equal(calls, 1);
});

test('byIsbn refuses a different ISBN even when the title matches', async () => {
  const google = createGoogleBooks({ key: 'secret', country: 'es', fetch: async () =>
    new Response(JSON.stringify({ items: [volume({ industryIdentifiers: [{ identifier: '9781111111111' }] })] }), { status: 200 }) });
  assert.equal(await google.byIsbn('0306406152'), null);
});

test('a failed call is retried and a timed-out call rejects', async () => {
  let calls = 0;
  const google = createGoogleBooks({ key: 'secret', country: 'es', fetch: async () => {
    calls++;
    return calls === 1 ? new Response('', { status: 500 }) : new Response(JSON.stringify({ items: [volume()] }), { status: 200 });
  } });
  await assert.rejects(google.byIsbn('0306406152'));
  assert.equal((await google.byIsbn('0306406152'))?.title, 'Example');
  assert.equal(calls, 2);
  const timeout = createGoogleBooks({ key: 'secret', country: 'es', fetch: (_input, init) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))) });
  await assert.rejects(timeout.search('Example'));
});
