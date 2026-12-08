import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        message = `Sync error (${parsed.operationType ?? 'operation'} on ${parsed.path ?? 'data'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B0F14] p-6">
          <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-6 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Something went wrong
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors"
            >
              Reload Courtline
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
