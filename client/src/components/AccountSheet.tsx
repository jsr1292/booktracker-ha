import BottomSheet from './BottomSheet';
import { formatSyncTime, useSyncStatus } from './SyncStatus';
import './AccountSheet.css';

interface Props {
  open: boolean;
  onClose: () => void;
  username: string | null;
  theme: 'dark' | 'light';
  onTheme: (theme: 'dark' | 'light') => void;
  onExport: () => void;
  onImport: () => void;
  onChangePassword: () => void;
  onFindCovers: () => void;
  coverProgress: string | null;
  onLogout: () => void;
}

const THEMES = [{ key: 'dark', label: 'Dark' }, { key: 'light', label: 'Light' }] as const;

function AccountContent({ onClose, username, theme, onTheme, onExport, onImport, onChangePassword, onFindCovers, coverProgress, onLogout }: Omit<Props, 'open'>) {
  const sync = useSyncStatus();
  return (
    <div className="account-sheet">
      <p className="account-sheet__name">{username ?? 'On this device'}</p>
      <p className="account-sheet__sync">Last sync: {formatSyncTime(sync.lastSyncedAt)}</p>
      <div className="segmented" role="group" aria-label="Theme">
        {THEMES.map(({ key, label }) => (
          <button key={key} type="button" className={`segmented-item${theme === key ? ' active' : ''}`} aria-pressed={theme === key}
            onClick={() => onTheme(key)}>{label}</button>
        ))}
      </div>
      <div className="account-sheet__rows">
        <button type="button" className="account-sheet__covers" onClick={onFindCovers}>
          <span>{coverProgress ? 'Finding covers…' : 'Find missing covers'}</span>
          {coverProgress && <small>{coverProgress}</small>}
        </button>
        <button type="button" onClick={() => { onExport(); onClose(); }}>Export</button>
        <button type="button" onClick={() => { onImport(); onClose(); }}>Import</button>
        <button type="button" onClick={onChangePassword}>Change password</button>
        <button type="button" className="account-sheet__logout" onClick={onLogout}>Log out</button>
      </div>
    </div>
  );
}

export default function AccountSheet({ open, ...props }: Props) {
  return (
    <BottomSheet open={open} onClose={props.onClose} title="Account">
      <AccountContent {...props} />
    </BottomSheet>
  );
}
