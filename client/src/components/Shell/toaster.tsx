import { X } from 'lucide-react';
import { useApp } from '@/lib/app-context';

export function Toaster() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-20 right-3 z-50 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2 md:bottom-4" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`rounded-lg border p-3 pr-9 shadow-lg ${
            toast.tone === 'error'
              ? 'border-destructive/30 bg-destructive/5 text-destructive'
              : 'border-border bg-popover text-popover-foreground'
          }`}
        >
          <div className="relative">
            <p className="text-sm font-medium">{toast.title}</p>
            {toast.description ? <p className="mt-0.5 text-xs opacity-80">{toast.description}</p> : null}
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="absolute right-0 top-0 rounded p-1 opacity-60 hover:opacity-100"
              aria-label="关闭提示"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
