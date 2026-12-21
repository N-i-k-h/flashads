import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[FlashAds UI ErrorBoundary]', error, info.componentStack);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAFAFA]">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E7EB] shadow-sm p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#FFF1E9] text-[#F36B32] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-[#222222]">
              Something went wrong
            </h1>
            <p className="text-sm text-[#777777]">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold transition"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Flash Ads
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
