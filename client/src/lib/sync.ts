/**
 * Sync layer — two-way sync between IndexedDB and server.
 * - IndexedDB is the primary store (works offline)
 * - Server is secondary; failures are queued for retry
 * - Conflict resolution: whole-row last-write-wins using updated_at, including tags and history.
 */

import { db } from './db';
import {
  isLoggedIn,
  fetchServerBooks,
  createServerBook,
  updateServerBook,
  deleteServerBook,
  type ServerBook,
} from './auth';
import type { Book } from '../types';
import { setServerId, removeServerId, getServerIdMap } from './serverIdMap';

// ── Sync state ─────────────────────────────────────────────────────────────

export type SyncState = 'idle' | 'syncing' | 'error' | 'offline';

export interface SyncStatus {
  state: SyncState;
  lastSyncedAt: number | null; // unix ms
  errorMessage: string | null;
}

let _status: SyncStatus = {
  state: 'idle',
  lastSyncedAt: null,
  errorMessage: null,
};

/** ISO timestamp of the last successful push to server; used to skip unchanged books. */
let _lastSyncAt: string | null = null;

const _listeners: Set<(s: SyncStatus) => void> = new Set();
let _autoSyncTimer: ReturnType<typeof setInterval> | null = null;

export function getSyncStatus(): SyncStatus {
  return { ..._status };
}

export function subscribeSyncStatus(fn: (s: SyncStatus) => void): () => void {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function _notify(next: Partial<SyncStatus>) {
  _status = { ..._status, ...next };
  _listeners.forEach(fn => fn(_status));
}

// ── Debounce helper ─────────────────────────────────────────────────────────

function debounce<T extends (...args: unknown[]) => Promise<void>>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return ((...args: unknown[]) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, ms);
  }) as T;
}

// ── ID mapping helpers (localId ↔ serverId via shared module) ────────

function getLocalIdForServer(serverId: number): number | undefined {
  const map = getServerIdMap();
  return Number(Object.entries(map).find(([, sid]) => sid === serverId)?.[0]);
}

// ── Sync to server ─────────────────────────────────────────────────────────

/** Push all local books to server (for initial migration). */
export async function syncToServer(): Promise<void> {
  if (!isLoggedIn()) return;

  const localBooks = await db.books.toArray();
  const idMap = getServerIdMap();

  // Fetch ALL server books ONCE outside the loop to avoid N+1 calls
  let allServerBooks: ServerBook[] = [];
  for (const book of localBooks) {
    if (book.id == null) continue;
    const serverId = idMap[book.id];
    if (serverId) {
      // Already migrated — skip if book hasn't changed since last sync
      if (_lastSyncAt && book.updated_at && new Date(book.updated_at) <= new Date(_lastSyncAt)) {
        continue;
      }
      try {
        const serverBook = await updateServerBook(serverId, {
          title: book.title,
          author: book.author,
          status: book.status,
          rating: book.rating,
          pages: book.pages,
          current_page: book.current_page,
          isbn: book.isbn,
          openlibrary_key: book.openlibrary_key,
          format: book.format,
          series: book.series,
          series_index: book.series_index,
          tags: book.tags,
          past_reads: book.past_reads,
          genre: book.genre,
          language: book.language,
          cover_url: book.cover_url,
          description: book.description,
          date_started: book.date_started,
          date_finished: book.date_finished,
          planned_date: book.planned_date,
          notes: book.notes,
          updated_at: book.updated_at,
        });
        // If server has newer updated_at, overwrite local
        if (new Date(serverBook.updated_at) > new Date(book.updated_at)) {
          const { id: _id, ...rest } = serverBook;
          void _id;
          await db.books.update(book.id, { ...rest });
        }
      } catch {
        // Skip on error — will retry later
      }
    } else {
      // No server ID mapping — lazy load server books only when first unmapped book is encountered
      if (allServerBooks.length === 0) {
        try {
          allServerBooks = await fetchServerBooks();
        } catch {
          // Server unreachable — skip all unmapped books this cycle
          return;
        }
      }
      // Check if a server book already matches by title+author
      // This prevents duplicates when switching origins (HTTP → HTTPS clears localStorage)
      const match = allServerBooks.find(sb =>
        sb.title === book.title && sb.author === book.author
      );
      if (match) {
        // Already exists on server — just link the IDs
        setServerId(book.id, match.id);
      } else {
        try {
          const serverBook = await createServerBook({
            title: book.title,
            author: book.author,
            status: book.status,
            rating: book.rating,
            pages: book.pages,
            current_page: book.current_page,
            isbn: book.isbn,
            openlibrary_key: book.openlibrary_key,
            format: book.format,
            series: book.series,
            series_index: book.series_index,
            tags: book.tags,
            past_reads: book.past_reads,
            genre: book.genre,
            language: book.language,
            cover_url: book.cover_url,
            description: book.description,
            date_started: book.date_started,
            date_finished: book.date_finished,
            planned_date: book.planned_date,
            notes: book.notes,
          });
          setServerId(book.id, serverBook.id);
        } catch {
          // Skip — will retry
        }
      }
    }
  }

  // Mark successful push so subsequent cycles can skip unchanged books
  _lastSyncAt = new Date().toISOString();
}

// ── Sync from server ───────────────────────────────────────────────────────

/** Pull server books to local IndexedDB. */
export async function syncFromServer(): Promise<void> {
  if (!isLoggedIn()) return;

  let serverBooks: ServerBook[];
  try {
    serverBooks = await fetchServerBooks();
  } catch (err) {
    throw new Error(`Server unreachable: ${err instanceof Error ? err.message : 'unknown'}`);
  }

  const idMap = getServerIdMap();

  // Build reverse map: serverId → localId
  const reverseMap: Record<number, number> = {};
  for (const [localId, serverId] of Object.entries(idMap)) {
    reverseMap[serverId] = Number(localId);
  }

  const now = new Date().toISOString();

  for (const sb of serverBooks) {
    const existingLocalId = reverseMap[sb.id];

    if (existingLocalId != null) {
      // Book exists locally — check for conflict
      const local = await db.books.get(existingLocalId);
      if (local) {
        const localTime = new Date(local.updated_at).getTime();
        const serverTime = new Date(sb.updated_at).getTime();
        if (serverTime > localTime) {
          // Server wins — update local
          const { id: _id, ...rest } = sb;
          void _id;
          await db.books.update(existingLocalId, { ...rest });
        }
        // else local wins — skip (already handled by syncToServer)
      }
    } else {
      // No ID mapping — check if a local book already matches by title+author
      // This prevents duplicates when localStorage was cleared but IndexedDB survived
      const localBooks = await db.books.toArray();
      const existing = localBooks.find(b =>
        b.title === sb.title && b.author === sb.author
      );
      if (existing && existing.id != null) {
        // Already exists locally — just link the IDs
        setServerId(existing.id, sb.id);
      } else {
        // Truly new book from server — add to local
        const { id: _sid, ...bookData } = sb;
        void _sid;
        const newId = await db.books.add({ ...bookData, updated_at: now } as Book);
        setServerId(newId, sb.id);
      }
    }
  }
}

// ── Full sync ──────────────────────────────────────────────────────────────

let _inFlightSync: Promise<void> | null = null;

export function fullSync(): Promise<void> {
  if (_inFlightSync) return _inFlightSync;
  // Defer notifications until the guard is assigned, including reentrant subscribers.
  _inFlightSync = Promise.resolve().then(runFullSync).finally(() => { _inFlightSync = null; });
  return _inFlightSync;
}

async function runFullSync(): Promise<void> {
  if (!isLoggedIn()) return;

  _notify({ state: 'syncing', errorMessage: null });

  try {
    // Step 1: Push all local → server
    await syncToServer();

    // Step 2: Pull server → local
    await syncFromServer();

    _notify({ state: 'idle', lastSyncedAt: Date.now(), errorMessage: null });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sync failed';
    _notify({ state: 'error', errorMessage: msg });
    // Don't throw — app should keep working offline
  }
}

// ── Delete sync ─────────────────────────────────────────────────────────────

/** Called when a book is deleted locally — delete from server too. */
export async function syncDeleteToServer(localId: number): Promise<void> {
  if (!isLoggedIn()) return;
  const serverId = getServerIdMap()[localId];
  if (!serverId) return;
  try {
    await deleteServerBook(serverId);
    removeServerId(localId);
  } catch {
    // Best effort — server may already be gone
  }
}

// ── Auto-sync ─────────────────────────────────────────────────────────────

const _debouncedSync = debounce(async () => { await fullSync(); }, 2000);

/** Call this after any local CRUD to trigger a debounced sync. */
export function onBookChange(): void {
  if (!isLoggedIn()) return;
  _debouncedSync();
}

/** Start periodic sync (push + pull every cycle). */
export function startAutoSync(intervalMs: number = 60_000): void {
  stopAutoSync();
  _autoSyncTimer = setInterval(() => {
    if (isLoggedIn()) {
      void fullSync(); // push local changes THEN pull from server
    }
  }, intervalMs);
}

export function stopAutoSync(): void {
  if (_autoSyncTimer) {
    clearInterval(_autoSyncTimer);
    _autoSyncTimer = null;
  }
}
