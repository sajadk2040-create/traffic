import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Pause, Play } from 'lucide-react';
import { encodeQrCode, qrMatrixToSvg } from '../sim/qrCode';
import { downloadTextFile } from '../sim/safety';

interface QrCodeViewProps {
  value: string;
  size?: number;
  caption?: string;
  downloadName?: string;
}

export const QrCodeView: React.FC<QrCodeViewProps> = ({
  value,
  size = 196,
  caption,
  downloadName = 'shiraz_share_qr.svg',
}) => {
  const qr = useMemo(() => (value ? encodeQrCode(value) : null), [value]);
  const svgMarkup = useMemo(() => (qr ? qrMatrixToSvg(qr, size, 4) : ''), [qr, size]);

  if (!qr) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-[8.2px] text-rose-800 font-bold">
        طول داده بیش از ظرفیت کد QR (۸۵۸ بایت) است. لطفاً حالت چندصفحه‌ای یا کد فشرده را استفاده کنید.
      </div>
    );
  }

  const total = qr.size + 8;
  let path = '';
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        path += `M${c + 4},${r + 4}h1v1h-1z`;
      }
    }
  }

  return (
    <div className="flex flex-col items-center gap-1.5 rounded-xl border border-teal-300 bg-white p-2.5 shadow-sm">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${total} ${total}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        className="rounded border border-slate-200 bg-white max-w-full h-auto"
        role="img"
        aria-label="کد QR اشتراک‌گذاری گزارش‌های میدانی"
      >
        <rect width={total} height={total} fill="#ffffff" />
        <path d={path} fill="#0f172a" />
      </svg>
      <div className="flex items-center justify-between w-full text-[7.8px] text-slate-600 gap-2">
        <span>
          نسخه {qr.version} · {qr.size}×{qr.size} · {qr.byteLength} بایت
        </span>
        <button
          onClick={() => downloadTextFile(downloadName, svgMarkup, 'image/svg+xml;charset=utf-8;')}
          className="px-1.5 py-0.5 rounded bg-slate-800 text-white font-bold flex items-center gap-0.5"
        >
          <Download className="w-2.5 h-2.5" /> ذخیره SVG
        </button>
      </div>
      {caption && <div className="text-[7.8px] text-teal-900 font-semibold text-center leading-tight">{caption}</div>}
    </div>
  );
};

interface PagedQrViewProps {
  pages: string[];
  size?: number;
  caption?: string;
}

/** Phase W: Animated multi-page QR player (`1/N`, `2/N`, ...) for offline transfer of 100+ reports. */
export const PagedQrView: React.FC<PagedQrViewProps> = ({ pages, size = 188, caption }) => {
  const [pageIdx, setPageIdx] = useState(0);
  const [playing, setPlaying] = useState(pages.length > 1);

  useEffect(() => {
    setPageIdx(0);
    setPlaying(pages.length > 1);
  }, [pages.length, pages[0]]);

  useEffect(() => {
    if (!playing || pages.length <= 1) return;
    const t = window.setInterval(() => {
      setPageIdx((i) => (i + 1) % pages.length);
    }, 1250);
    return () => window.clearInterval(t);
  }, [playing, pages.length]);

  const safeIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const current = pages[safeIdx] ?? '';

  return (
    <div className="space-y-1.5">
      <QrCodeView
        value={current}
        size={size}
        downloadName={`shiraz_qr_page_${safeIdx + 1}_of_${pages.length}.svg`}
        caption={caption}
      />
      {pages.length > 1 && (
        <div className="flex items-center justify-between gap-1 rounded-lg bg-slate-900 text-white px-2 py-1 text-[8px] font-bold">
          <button
            onClick={() => setPageIdx((i) => (i - 1 + pages.length) % pages.length)}
            className="p-0.5 rounded bg-slate-700 hover:bg-slate-600"
            title="صفحه قبلی"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setPlaying((p) => !p)}
            className="px-2 py-0.5 rounded bg-teal-600 hover:bg-teal-500 flex items-center gap-1"
          >
            {playing ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
            صفحه {safeIdx + 1} از {pages.length}
          </button>
          <button
            onClick={() => setPageIdx((i) => (i + 1) % pages.length)}
            className="p-0.5 rounded bg-slate-700 hover:bg-slate-600"
            title="صفحه بعدی"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
