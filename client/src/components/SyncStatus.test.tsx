import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { SyncStatus } from '../lib/sync';

const mocks = vi.hoisted(() => ({ listener: (_status: SyncStatus) => {} }));
vi.mock('../lib/sync', () => ({
  getSyncStatus: () => ({ state: 'idle', lastSyncedAt: null, errorMessage: null }),
  subscribeSyncStatus: (listener: typeof mocks.listener) => { mocks.listener = listener; return () => {}; },
}));
import SyncStatusIndicator from './SyncStatus';

afterEach(cleanup);

test('shows nothing while synced or syncing, and the details when offline or failing', () => {
  const { container } = render(<SyncStatusIndicator />);
  expect(container.firstChild).toBeNull();
  act(() => mocks.listener({ state: 'syncing', lastSyncedAt: null, errorMessage: null }));
  expect(container.firstChild).toBeNull();
  act(() => mocks.listener({ state: 'error', lastSyncedAt: null, errorMessage: 'Server unreachable' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sync error' }));
  expect(screen.getByRole('status').textContent).toContain('Server unreachable');
  act(() => mocks.listener({ state: 'offline', lastSyncedAt: null, errorMessage: null }));
  expect(screen.getByRole('button', { name: 'Offline' })).toBeTruthy();
});
