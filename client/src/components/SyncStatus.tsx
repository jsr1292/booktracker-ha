import { useState, useEffect } from 'react';
import { getSyncStatus, subscribeSyncStatus, type SyncStatus } from '../lib/sync';
import Icon from './Icon';

export function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Never';
  const diff = Math.round((Date.now() - ts) / 1000);
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function useSyncStatus(): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>(getSyncStatus);
  useEffect(() => {
    setStatus(getSyncStatus()); // it may have changed between render and subscribe
    return subscribeSyncStatus(setStatus);
  }, []);
  return status;
}

/** Nothing while all is well; offline or a failing sync shows a button with the details. */
export default function SyncStatusIndicator() {
  const status = useSyncStatus();
  const [showDetails, setShowDetails] = useState(false);
  const failing = status.state === 'offline' || status.state === 'error';
  useEffect(() => { if (!failing) setShowDetails(false); }, [failing]);
  if (!failing) return null;
  const label = status.state === 'offline' ? 'Offline' : 'Sync error';

  return (
    <div className="sync-status">
      <button type="button" className="header-button sync-status__button" aria-label={label} aria-expanded={showDetails}
        title={`${label}. Last sync: ${formatSyncTime(status.lastSyncedAt)}`}
        onClick={() => setShowDetails(!showDetails)} onBlur={() => setShowDetails(false)}>
        <Icon name="offline" size={21} />
      </button>
      {showDetails && (
        <div className="sync-status__details" role="status">
          <strong>{label}</strong>
          <span>Last sync: {formatSyncTime(status.lastSyncedAt)}</span>
          {status.errorMessage && <span className="sync-status__error">{status.errorMessage}</span>}
        </div>
      )}
    </div>
  );
}
