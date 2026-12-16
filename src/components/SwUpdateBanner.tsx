import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

/**
 * Phase BN: Graceful PWA Update Banner.
 * Shows a non-intrusive RTL prompt when a new Service Worker waits in the background,
 * instead of forcefully reloading mid-form. Zero localStorage keys are cleared on update.
 */
export const SwUpdateBanner: React.FC = () => {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let refreshing = false;

    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg.waiting) setWaitingWorker(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(nw);
              setDismissed(false);
            }
          });
        });
      })
      .catch(() => {});

    return () => navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
  }, []);

  if (!waitingWorker || dismissed) return null;

  return (
    <div
      dir="rtl"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white border border-emerald-400/50 shadow-2xl rounded-2xl px-4 py-2.5 flex items-center gap-3 max-w-[92vw]"
    >
      <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
      <div className="text-[11px] leading-snug">
        <div className="font-extrabold">نسخه جدید سامانه آماده است</div>
        <div className="text-slate-300 text-[10px]">به‌روزرسانی امن و بدون حذف داده‌های شما</div>
      </div>
      <button
        onClick={() => waitingWorker.postMessage({ type: 'SKIP_WAITING' })}
        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0"
      >
        به‌روزرسانی
      </button>
      <button
        onClick={() => setDismissed(true)}
        className="p-1 rounded-lg text-slate-300 hover:bg-white/10"
        title="بعداً"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
