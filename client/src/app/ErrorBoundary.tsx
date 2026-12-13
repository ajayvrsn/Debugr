import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page-loading" role="alert">
        This part of the workspace could not be loaded.
        <button className="button" onClick={() => window.location.reload()}>
          Reload Debugr
        </button>
      </main>
    );
  }
}
