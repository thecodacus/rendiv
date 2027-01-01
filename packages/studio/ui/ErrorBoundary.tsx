import React from 'react';
import { colors, fonts } from './styles';

// Catches runtime errors in user composition code so Studio chrome stays alive.
// Resets automatically on Vite HMR updates.
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackLabel?: string },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode; fallbackLabel?: string }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidMount() {
    // Reset error state when Vite pushes a hot update
    const hot = (import.meta as any).hot as
      | { on: (e: string, cb: () => void) => void; off?: (e: string, cb: () => void) => void }
      | undefined;
    if (hot) {
      this._hmrHandler = () => this.setState({ error: null });
      hot.on('vite:beforeUpdate', this._hmrHandler);
    }
  }

  componentWillUnmount() {
    const hot = (import.meta as any).hot as
      | { off?: (e: string, cb: () => void) => void }
      | undefined;
    if (hot?.off && this._hmrHandler) {
      hot.off('vite:beforeUpdate', this._hmrHandler);
    }
  }

  private _hmrHandler: (() => void) | null = null;

  render() {
    if (this.state.error) {
      const label = this.props.fallbackLabel ?? 'Component';
      return (
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column' as const,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          color: colors.error,
          fontFamily: fonts.sans,
          gap: 12,
        }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{label} Error</div>
          <pre style={{
            maxWidth: '90%',
            maxHeight: 200,
            overflow: 'auto',
            padding: 12,
            borderRadius: 6,
            backgroundColor: 'rgba(248,81,73,0.1)',
            border: '1px solid rgba(248,81,73,0.3)',
            fontSize: 12,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            color: '#e0a060',
          }}>
            {this.state.error.message}
          </pre>
          <div style={{ fontSize: 11, color: colors.textSecondary }}>Fix the error and save — Studio will recover automatically via HMR.</div>
        </div>
      );
    }
    return this.props.children;
  }
}
