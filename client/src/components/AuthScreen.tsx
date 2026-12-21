import React, { useState, useRef, useCallback, useEffect } from 'react';
import { login, register } from '../lib/auth';

const inputStyle = (hasError?: boolean): React.CSSProperties => ({
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 14px',
  paddingRight: '44px',
  background: 'var(--fill-1)',
  border: `1px solid ${hasError ? 'rgba(239,68,68,0.4)' : 'var(--glass-stroke)'}`,
  borderRadius: 'var(--r-sm)',
  color: 'var(--text)',
  fontSize: 13,
  fontFamily: 'var(--font-ui)',
  outline: 'none',
  transition: 'border-color 0.2s',
});

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  color: 'var(--text2)',
  
  
  marginBottom: 6,
};

function PasswordField({ value, onChange, autoComplete, hasError, visible, onToggle }: {
  value: string; onChange: (v: string) => void;
  autoComplete: string; hasError?: boolean;
  visible: boolean; onToggle: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div style={{ position: 'relative' }}>
      <input
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={e => onChange(e.target.value)}
        required
        minLength={8}
        maxLength={256}
        autoComplete={autoComplete}
        placeholder={visible ? 'Min. 6 characters' : '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022'}
        style={inputStyle(hasError)}
        onFocus={e => { e.target.style.borderColor = 'rgba(201,168,76,0.4)'; }}
        onBlur={e => { e.target.style.borderColor = hasError ? 'rgba(239,68,68,0.4)' : 'var(--glass-stroke)'; }}
      />
      <button
        type="button"
        onMouseDown={e => e.preventDefault()}
        onTouchStart={e => e.preventDefault()}
        onClick={e => { e.preventDefault(); onToggle(); }}
        style={{
          position: 'absolute',
          right: 8,
          top: '50%',
          transform: 'translateY(-50%)',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'var(--text3)',
          fontSize: 14,
          padding: '10px',
          lineHeight: 1,
          minWidth: 44,
          minHeight: 44,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center' }}
        title={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? '\uD83D\uDE48' : '\uD83D\uDC41\uFE0F'}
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



  return (
    <div style={{
      background: 'transparent',
      minHeight: '100dvh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'safe center',
      padding: '24px',
      paddingBottom: '120px',
      fontFamily: 'var(--font-ui)',
      color: 'var(--text)' }}>
      {/* Logo */}
      <div style={{ textAlign: 'center', marginBottom: 40 }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>📚</div>
        <div style={{
          fontSize: 18,
          fontWeight: 700,
          
          color: 'var(--gold)' }}>
          Book Tracker
        </div>
        <div style={{
          fontSize: 11,
          color: 'var(--text3)',
          
          marginTop: 6 }}>
          {mode === 'login' ? 'Sign in to sync your library' : 'Create an account to sync'}
        </div>
      </div>

      {/* Form card */}
      <div style={{
        width: '100%',
        maxWidth: 340,
        background: 'var(--glass-3)',
        backdropFilter: 'blur(var(--blur-3)) saturate(180%)',
        WebkitBackdropFilter: 'blur(var(--blur-3)) saturate(180%)',
        border: '1px solid var(--glass-stroke)',
        borderRadius: 'var(--r-xl)',
        padding: '28px 24px',
        boxShadow: 'var(--glass-highlight), var(--glass-shadow)' }}>
        {/* Sign in / Register toggle: only when there is something to toggle */}
        {registrationEnabled && (
          <div className="segmented" style={{ marginBottom: 24 }}>
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); setConfirmPassword(''); }}
              className={`segmented-item${mode === 'login' ? ' active' : ''}`}
              style={{ flex: 1, minHeight: 44 }}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(null); }}
              className={`segmented-item${mode === 'register' ? ' active' : ''}`}
              style={{ flex: 1, minHeight: 44 }}
            >
              Register
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Username */}
          <div style={{ marginBottom: 16 }}>
            <label style={labelStyle}>Username</label>
            <input
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
              minLength={3}
              maxLength={50}
              autoComplete="username"
              placeholder="your username"
              style={inputStyle()}
              onFocus={e => { e.target.style.borderColor = 'rgba(201,168,76,0.4)'; }}
              onBlur={e => { e.target.style.borderColor = 'var(--glass-stroke)'; }}
            />
          </div>

          {/* Password */}
          <div style={{ marginBottom: mode === 'register' ? 12 : 24 }}>
            <label style={labelStyle}>Password</label>
            <PasswordField
              value={password}
              onChange={setPassword}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              visible={showPassword}
              onToggle={() => setShowPassword(!showPassword)}
            />
          </div>

          {/* Confirm Password (register only) */}
          {mode === 'register' && (
            <div style={{ marginBottom: 24 }}>
              <label style={labelStyle}>Confirm Password</label>
              <PasswordField
                value={confirmPassword}
                onChange={setConfirmPassword}
                autoComplete="new-password"
                hasError={confirmPassword.length > 0 && password !== confirmPassword}
                visible={showConfirm}
                onToggle={() => setShowConfirm(!showConfirm)}
              />
              {confirmPassword.length > 0 && password !== confirmPassword && (
                <div style={{ fontSize: 11, color: '#fc8181', marginTop: 4 }}>Passwords don't match</div>
              )}
            </div>
          )}

          {error && (
            <div style={{
              background: 'rgba(239,68,68,0.1)',
              border: '1px solid rgba(239,68,68,0.25)',
              borderRadius: 'var(--r-sm)',
              padding: '10px 14px',
              marginBottom: 16,
              fontSize: 11,
              color: '#fc8181',
              lineHeight: 1.4 }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || (mode === 'register' && password !== confirmPassword)}
            style={{
              width: '100%',
              padding: '12px',
              background: (loading || (mode === 'register' && password !== confirmPassword))
                ? 'rgba(201,168,76,0.2)'
                : 'linear-gradient(135deg, #c9a84c, #b8943f)',
              border: 'none',
              borderRadius: 'var(--r-sm)',
              color: 'var(--bg)',
              fontSize: 12,
              fontWeight: 700,
              fontFamily: 'var(--font-ui)',
              
              
              cursor: (loading || (mode === 'register' && password !== confirmPassword)) ? 'not-allowed' : 'pointer',
              transition: 'opacity 0.2s' }}
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        {/* Forgot password link (login mode only) */}
        {mode === 'login' && (
          <div style={{ marginTop: 16, textAlign: 'center' }}>
            <button
              onClick={() => setError('Password reset is not available yet. This is a self-hosted app — you can reset the database from the addon settings.')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text3)',
                fontSize: 11,
                fontFamily: 'var(--font-ui)',
                cursor: 'pointer',
                textDecoration: 'underline',
                textUnderlineOffset: 3 }}
            >
              Forgot password?
            </button>
          </div>
        )}

        {(hasPreviousLogin || !registrationEnabled) && (
          <div style={{
            marginTop: 20,
            paddingTop: 16,
            borderTop: '1px solid var(--glass-stroke)',
            textAlign: 'center' }}>
            <button
              onClick={onOfflineMode}
              style={{
                background: 'none',
                border: '1px solid var(--glass-stroke)',
                borderRadius: 'var(--r-pill)',
                color: 'var(--text3)',
                fontSize: 11,
                fontFamily: 'var(--font-ui)',
                padding: '8px 16px',
                cursor: 'pointer',
                transition: 'all 0.2s' }}
              onMouseOver={e => { (e.target as HTMLElement).style.color = 'var(--text2)'; (e.target as HTMLElement).style.borderColor = 'var(--border-strong)'; }}
              onMouseOut={e => { (e.target as HTMLElement).style.color = 'var(--text3)'; (e.target as HTMLElement).style.borderColor = 'var(--glass-stroke)'; }}
            >
              Continue offline
            </button>
          </div>
        )}
      </div>

      <div style={{
        marginTop: 32,
        fontSize: 11,
        color: 'var(--text3)',
        
        
        textAlign: 'center' }}>
        Your books are stored locally on your device.<br />
        Contact the admin for an account to sync across devices.
      </div>
    </div>
  );
}
