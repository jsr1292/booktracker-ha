import React, { useState, useEffect } from 'react';
import { login, register } from '../lib/auth';
import './AuthScreen.css';

function EyeIcon({ off }: { off: boolean }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>{off && <path d="m4 4 16 16"/>}
  </svg>;
}

function PasswordField({ id, value, onChange, autoComplete, hasError, describedBy, visible, onToggle }: {
  id: string; value: string; onChange: (v: string) => void;
  autoComplete: string; hasError?: boolean; describedBy?: string;
  visible: boolean; onToggle: () => void;
}) {
  return (
    <div className="au-password">
      <input
        id={id}
        className="input-field"
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={e => onChange(e.target.value)}
        required
        minLength={8}
        maxLength={256}
        autoComplete={autoComplete}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        placeholder={visible ? 'Min. 8 characters' : '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'}
      />
      <button
        type="button"
        onMouseDown={e => e.preventDefault()}
        onTouchStart={e => e.preventDefault()}
        onClick={e => { e.preventDefault(); onToggle(); }}
        title={visible ? 'Hide password' : 'Show password'}
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        <EyeIcon off={visible} />
      </button>
    </div>
  );
}

interface Props {
  onAuthenticated: () => void;
  onOfflineMode: () => void;
}

export default function AuthScreen({ onAuthenticated, onOfflineMode }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Off until the server says otherwise: avoids flashing a Register tab that then disappears.
  const [registrationEnabled, setRegistrationEnabled] = useState(false);
  const [hasPreviousLogin, setHasPreviousLogin] = useState(false);

  useEffect(() => {
    // Fetch registration config from server
    const apiBase = localStorage.getItem('apiBase') || '';
    fetch(`${apiBase}/api/auth/config`)
      .then(r => r.json())
      .then(data => setRegistrationEnabled(data.registrationEnabled === true))
      .catch(() => {}); // Unreachable server: registering would fail anyway, so keep it hidden
    
    // Check if user has previously logged in (has a token)
    const token = localStorage.getItem('token');
    setHasPreviousLogin(!!token);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords don\'t match');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await login(username, password);
      } else {
        await register(username, password);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };



  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;
  const blocked = loading || (mode === 'register' && password !== confirmPassword);

  return (
    <main className="au">
      <div className="au-column">
        <header className="au-brand">
          <img src="/icons/icon-192.png" alt="" width="80" height="80" />
          <h1>Book Tracker</h1>
          <p>{mode === 'login' ? 'Sign in to sync your library' : 'Create an account to sync'}</p>
        </header>

        {/* Sign in / Register toggle: only when there is something to toggle */}
        {registrationEnabled && (
          <div className="segmented au-mode">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); setConfirmPassword(''); }}
              className={`segmented-item${mode === 'login' ? ' active' : ''}`}
              aria-pressed={mode === 'login'}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(null); }}
              className={`segmented-item${mode === 'register' ? ' active' : ''}`}
              aria-pressed={mode === 'register'}
            >
              Register
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="au-form">
          <div>
            <label className="au-label" htmlFor="au-username">Username</label>
            <input
              id="au-username"
              className="input-field"
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
              minLength={3}
              maxLength={50}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="your username"
            />
          </div>

          <div>
            <label className="au-label" htmlFor="au-password">Password</label>
            <PasswordField
              id="au-password"
              value={password}
              onChange={setPassword}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              visible={showPassword}
              onToggle={() => setShowPassword(!showPassword)}
            />
          </div>

          {/* Confirm Password (register only) */}
          {mode === 'register' && (
            <div>
              <label className="au-label" htmlFor="au-confirm">Confirm Password</label>
              <PasswordField
                id="au-confirm"
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
                hasError={mismatch}
                describedBy={mismatch ? 'au-mismatch' : undefined}
                visible={showConfirm}
                onToggle={() => setShowConfirm(!showConfirm)}
              />
              {mismatch && <p id="au-mismatch" className="au-error">Passwords don't match</p>}
            </div>
          )}

          {error && <p className="au-error" role="alert">{error}</p>}

          <button type="submit" className="btn-primary au-submit" disabled={blocked}>
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        {/* Forgot password link (login mode only) */}
        {mode === 'login' && (
          <button type="button" className="au-link" onClick={() => setError('Password reset is not available yet. This is a self-hosted app — you can reset the database from the addon settings.')}>
            Forgot password?
          </button>
        )}

        {(hasPreviousLogin || !registrationEnabled) && (
          <button type="button" className="au-link au-link--offline" onClick={onOfflineMode}>
            Continue offline
          </button>
        )}

        <p className="au-foot">
          Your books are stored locally on your device.<br />
          Contact the admin for an account to sync across devices.
        </p>
      </div>
    </main>
  );
}
