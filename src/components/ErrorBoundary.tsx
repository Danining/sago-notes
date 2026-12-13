import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || '알 수 없는 렌더링 오류' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Sago Notes] Render Error:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#FAF8F5] p-6 text-[#1C1B18]">
          <div className="max-w-md rounded-2xl border border-[#E5E0D6] bg-white p-6 shadow-lg space-y-3">
            <h1 className="text-base font-bold">Sago Notes 화면을 복구하는 중 문제가 발생했습니다</h1>
            <p className="rounded-lg bg-red-50 p-3 font-mono text-xs text-red-700 break-all">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#1E4E8C] px-4 py-2 text-xs font-semibold text-white"
            >
              페이지 새로고침
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
