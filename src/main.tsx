import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function lockMobileViewport(): void {
  const isScrollableModal = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    const el = target.closest('.allow-touch-scroll');
    return Boolean(el && el.scrollHeight > el.clientHeight);
  };

  const isInteractiveUiControl = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('button, a, input, select, textarea, [role="button"], [data-allow-touch]'));
  };

  // Prevent iOS Safari pull-to-refresh, pinch-zoom, rubber-band scroll, and edge swipe-back
  // without blocking taps on interactive UI buttons near screen edges.
  document.body.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches && e.touches.length > 1) {
        e.preventDefault();
        return;
      }
      if (e.target instanceof Element && e.target.tagName === 'CANVAS') {
        e.preventDefault();
        return;
      }
      const interactive = isInteractiveUiControl(e.target);
      const t = e.touches && e.touches[0];
      if (!interactive && t && (t.clientX <= 24 || t.clientX >= window.innerWidth - 24)) {
        e.preventDefault();
        return;
      }
      if (!interactive && !isScrollableModal(e.target)) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  document.body.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (e.touches && e.touches.length > 1) {
        e.preventDefault();
        return;
      }
      if (!isScrollableModal(e.target)) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  ['gesturestart', 'gesturechange', 'gestureend'].forEach((evt) => {
    document.addEventListener(
      evt,
      (e) => {
        e.preventDefault();
      },
      { passive: false },
    );
  });
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  public state = { hasError: false };

  public static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh w-full flex-col items-center justify-center bg-[#181920] p-6 text-center text-[#F8FAFC]">
          <div className="max-w-sm rounded-2xl border-[3px] border-[#111318] bg-[#fff8df] p-6 text-[#1c1a16] shadow-[6px_6px_0_#111318]">
            <h1 className="font-display text-xl font-extrabold">Xe bánh tráng gặp sự cố nhỏ</h1>
            <p className="mt-2 text-sm text-[#4b4437]">
              Trình duyệt vừa gặp lỗi ngoài ý muốn. Tiến trình đã lưu của bạn vẫn được giữ nguyên.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 w-full cursor-pointer rounded-xl border-[3px] border-[#111318] bg-[#F59E0B] px-4 py-2.5 font-display text-sm font-extrabold text-[#111318] shadow-[3px_3px_0_#111318] hover:bg-[#FBBF24]"
            >
              Tải lại trò chơi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

lockMobileViewport();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>,
  );
}
