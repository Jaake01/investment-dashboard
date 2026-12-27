import { Component, type ReactNode } from 'react';

// Instead of a blank page. The stored data is untouched, so reloading is safe.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <h1>畫面發生錯誤</h1>
        <p>你的資料沒有遺失。重新載入通常就能恢復。</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          重新載入
        </button>
        <pre>{this.state.error.message}</pre>
      </div>
    );
  }
}
