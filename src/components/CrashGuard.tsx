import { Component, type ReactNode } from 'react';

/** If a screen throws while rendering, show an honest message with a reload button instead of a blank page. */
export class CrashGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="fixed inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center" style={{ background: '#07050f', color: '#cbd5e1' }}>
        <div className="font-orbitron text-sm tracking-widest" style={{ color: 'var(--primary)' }}>J.A.R.V.I.S.</div>
        <div className="font-mono-tech text-xs">A screen failed to draw. Nothing was changed or sent. Reload to continue.</div>
        <button type="button" onClick={() => window.location.reload()} className="font-mono-tech text-xs tracking-widest border rounded px-4 py-2" style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}>RELOAD</button>
      </div>
    );
  }
}
