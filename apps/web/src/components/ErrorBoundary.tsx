import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Log only non-sensitive error metadata for browser diagnostics.
    console.error('[Pesa-plan UI Error]', {
      name: error.name,
      message: error.message,
      componentStack: info.componentStack?.slice(0, 500),
    });
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="auth-layout" role="alert">
          <div className="panel" style={{ maxWidth: 480, margin: '2rem auto', padding: '1.5rem' }}>
            <h1>Something went wrong</h1>
            <p>
              An unexpected interface error occurred. No financial records were altered. Please
              reload the page to continue.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload application
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
