import 'fake-indexeddb/auto';
import { expect, test, vi } from 'vitest';
import type { Book, Stats } from '../types';
vi.mock('./auth', () => ({ isLoggedIn: () => false }));
import { db, computeStats } from './db';

// Node is only needed by this opt-in integration test; the browser project has no Node typings.
const { process } = globalThis as unknown as { process: { env: Record<string, string | undefined>; execPath: string; cwd(): string } };

// Run externally with Node 20 and BOOKTRACKER_API_PARITY=1: the sandbox cannot bind sockets.
// This starts an isolated temporary API database, never the developer's or live database.
test.skipIf(process.env.BOOKTRACKER_API_PARITY !== '1')('API and offline stats agree field by field on read edge cases', async () => {
  const year = new Date().getFullYear();
  const fixtures = [
    { title: 'Three reads', status: 'finished', pages: 120, date_started: `${year}-03-01`, date_finished: `${year}-03-03`,
      past_reads: [{ date_started: null, date_finished: `${year}-01-02`, rating: 1 },
        { date_started: `${year}-02-02`, date_finished: `${year}-02-02`, rating: 2 }] },
    { title: 'Past-only re-read', status: 'reading', pages: 80,
      past_reads: [{ date_started: null, date_finished: `${year}-02-03`, rating: 4 }] },
    { title: 'No pages', status: 'finished', date_finished: `${year}-04-01` },
    { title: 'Corrupt history', status: 'reading' },
  ];
  const script = `
    import { startServer } from './test/helpers.ts';
    import Database from 'better-sqlite3';
    import { join } from 'node:path';
    const server = await startServer();
    try {
      await server.createUser('parity');
      const login = await server.request('/api/auth/login', { username: 'parity', password: 'test-password' });
      if (!login.ok) throw new Error(await login.text());
      const headers = { Authorization: 'Bearer ' + (await login.json()).token };
      for (const book of JSON.parse(process.env.PARITY_FIXTURES)) {
        const result = await server.request('/api/books', book, headers);
        if (result.status !== 201) throw new Error(await result.text());
      }
      const connection = new Database(join(server.dataDir, 'database.sqlite'));
      try { connection.prepare('UPDATE books SET past_reads=? WHERE title=?').run('{broken', 'Corrupt history'); }
      finally { connection.close(); }
      const books = await server.request('/api/books', undefined, headers);
      const stats = await server.request('/api/stats', undefined, headers);
      if (!books.ok || !stats.ok) throw new Error(await stats.text());
      process.stdout.write(JSON.stringify({ books: await books.json(), stats: await stats.json() }));
    } finally { await server.stop(); }
  `;
  const { execFile } = await vi.importActual<{ execFile: (...args: unknown[]) => void }>('node:child_process');
  const stdout = await new Promise<string>((resolve, reject) => {
    execFile(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      cwd: `${process.cwd()}/../api`, env: { ...process.env, PARITY_FIXTURES: JSON.stringify(fixtures) }, timeout: 25000,
    }, (error: Error | null, output: string) => error ? reject(error) : resolve(output));
  });
  const result = JSON.parse(stdout) as { books: Book[]; stats: Stats };
  await db.books.clear();
  // Exercise raw corrupt local history too, rather than only the already-normalized API output.
  await db.books.bulkPut(result.books.map(book => book.title === 'Corrupt history'
    ? { ...book, past_reads: '{broken' } as unknown as Book : book));
  const local = await computeStats();
  for (const field of ['total_finished', 'total_reads', 'rereads_count', 'books_per_month', 'pages_per_month', 'reading_goal_progress'] as const) {
    expect(local[field], field).toEqual(result.stats[field]);
  }
  expect(local).toMatchObject({ total_finished: 3, total_reads: 5, rereads_count: 3, reading_goal_progress: 5 });
}, 30000);
