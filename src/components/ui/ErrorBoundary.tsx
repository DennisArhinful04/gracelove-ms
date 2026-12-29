import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        readable = `Access or database error during ${parsed.operationType || 'operation'} on ${parsed.path || 'record'}: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('GraceLove Chapel Portal ErrorBoundary:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#F5F7F5] flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-[#E2E8E2] rounded-xl p-8 text-center">
          <div className="flex justify-center mb-5">
            <BrandLogo size="md" />
          </div>
          <div className="mx-auto mb-4 h-11 w-11 rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-semibold text-[#172B18]">Something interrupted this view</h1>
          <p className="mt-2 text-sm text-[#64748B] leading-relaxed break-words">
            {this.state.message}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Button onClick={() => window.location.reload()}>
              <RefreshCw className="h-4 w-4" />
              Reload Portal
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
