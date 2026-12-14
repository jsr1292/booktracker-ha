import React from 'react';

interface Props { children: React.ReactNode; fallback?: React.ReactNode; }
interface State { hasError: boolean; message: string; }

export default class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(err: Error): State {
    return { hasError: true, message: err.message };
  }
  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          padding: '48px 24px', textAlign: 'center', minHeight: '60vh', gap: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>
            Something went wrong
          </div>
          <div style={{ fontSize: 13, color: 'var(--text3)', maxWidth: 300 }}>
            {this.state.message}
          </div>
          <button
            onClick={() => this.setState({ hasError: false, message: '' })}
            style={{
              marginTop: 8, padding: '8px 20px', background: 'var(--fill-1)',
              color: 'var(--text)', border: '1px solid var(--glass-stroke)', borderRadius: 'var(--r-pill)',
              fontSize: 13, cursor: 'pointer' }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
