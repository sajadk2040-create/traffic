import React, { useEffect, useRef, useState } from 'react';
import { Camera, ClipboardPaste, ImageUp, QrCode, X } from 'lucide-react';
import { PagedQrCollector } from '../sim/crowdReports';
import { decodeQrImageData } from '../sim/qrDecode';

interface DetectedQr {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedQr[]>;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
}

function getBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDecoded: (rawText: string) => void;
  onToast?: (msg: string) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  onClose,
  onDecoded,
  onToast,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const collectorRef = useRef<PagedQrCollector>(new PagedQrCollector());
  const [camActive, setCamActive] = useState(false);
  const [status, setStatus] = useState('');
  const [manualText, setManualText] = useState('');
  const [pagedProgress, setPagedProgress] = useState<{ got: number; total: number; list: number[] } | null>(null);
  const hasDetector = Boolean(getBarcodeDetectorCtor());

  const stopCamera = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      collectorRef.current.reset();
      setPagedProgress(null);
    }
    return () => stopCamera();
  }, [open]);

  if (!open) return null;

  const deliver = (raw: string, src: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const res = collectorRef.current.ingest(clean);
    if (res.isPaged && !res.complete) {
      setPagedProgress({ got: res.receivedPages.length, total: res.totalPages, list: res.receivedPages });
      setStatus(`صفحه ${res.page} از ${res.totalPages} دریافت شد (${res.receivedPages.length}/${res.totalPages}). صفحه بعدی را اسکن یا بارگذاری کنید...`);
      return;
    }
    stopCamera();
    collectorRef.current.reset();
    setPagedProgress(null);
    const finalPayload = res.assembledCode ?? clean;
    onDecoded(finalPayload);
    onToast?.(
      res.isPaged
        ? `تمامی ${res.totalPages} صفحه QR از «${src}» دریافت و ادغام شد`
        : `کد اشتراک از «${src}» دریافت و بررسی شد`
    );
    onClose();
  };

  const decodeCanvasFallback = (bmp: ImageBitmap): string | null => {
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const cw = Math.max(21, Math.round(bmp.width * scale));
    const ch = Math.max(21, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(bmp, 0, 0, cw, ch);
    const imgData = ctx.getImageData(0, 0, cw, ch);
    return decodeQrImageData(imgData);
  };

  const startCamera = async () => {
    const Detector = getBarcodeDetectorCtor();
    if (!Detector) {
      setStatus('دوربین زنده در این مرورگر نیازمند BarcodeDetector است، اما دکمه «از تصویر» با رمزگشای داخلی TypeScript بدون وابستگی روی همه مرورگرها کار می‌کند!');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatus('دسترسی به دوربین در این محیط در دسترس نیست (نیازمند HTTPS یا گوشی).');
      return;
    }
    try {
      stopCamera();
      setStatus('در حال فعال‌سازی دوربین پشت...');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
      setStatus('دوربین را مقابل کد QR (تک‌صفحه یا چندصفحه‌ای) نگه دارید...');
      const detector = new Detector({ formats: ['qr_code'] });
      timerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const hits = await detector.detect(videoRef.current);
          const found = hits.find((h) => h.rawValue && h.rawValue.trim().length > 0);
          if (found?.rawValue) {
            deliver(found.rawValue, 'دوربین');
          }
        } catch {
          // Ignore single-frame detection errors while camera focuses
        }
      }, 250);
    } catch {
      stopCamera();
      setStatus('عدم اجازه دسترسی به دوربین. از «از تصویر» (رمزگشای داخلی) یا «کلیپ‌بورد» استفاده کنید.');
    }
  };

  const handleImageUpload = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    try {
      setStatus('در حال تحلیل تصویر QR...');
      const bmp = await createImageBitmap(file);
      let decoded: string | null = null;

      // 1) Try native BarcodeDetector first when available
      const Detector = getBarcodeDetectorCtor();
      if (Detector) {
        try {
          const detector = new Detector({ formats: ['qr_code'] });
          const hits = await detector.detect(bmp);
          decoded = hits.find((h) => h.rawValue && h.rawValue.trim().length > 0)?.rawValue ?? null;
        } catch { /* fallback below */ }
      }

      // 2) Pure-TypeScript software QR decoder fallback (works on Firefox / iOS Safari / desktop!)
      if (!decoded) {
        decoded = decodeCanvasFallback(bmp);
      }

      bmp.close?.();
      if (decoded) {
        deliver(decoded, Detector ? 'تصویر QR' : 'تصویر QR (رمزگشای داخلی)');
      } else {
        setStatus('کد QR معتبری در تصویر پیدا نشد. لطفاً تصویر واضح، بدون برش و با حاشیه سفید انتخاب کنید.');
      }
    } catch {
      setStatus('خطا در خواندن تصویر QR.');
    }
  };

  const handleClipboardPaste = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setStatus('دسترسی مستقیم به کلیپ‌بورد در دسترس نیست؛ کد را دستی در کادر زیر وارد کنید.');
      return;
    }
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt.trim()) {
        setStatus('کلیپ‌بورد خالی است.');
        return;
      }
      setManualText(txt.trim());
      deliver(txt, 'کلیپ‌بورد');
    } catch {
      setStatus('اجازه خواندن کلیپ‌بورد داده نشد؛ متن را دستی داخل کادر Paste کنید.');
    }
  };

  return (
    <div className="fixed inset-0 z-[1350] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 p-3 space-y-2.5 text-[10px]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <div className="flex items-center gap-1.5 font-extrabold text-slate-900 text-xs">
            <QrCode className="w-4 h-4 text-teal-700" />
            اسکنر QR (دوربین + رمزگشای تصویر داخلی + چندصفحه‌ای)
          </div>
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Multi-page Progress Pill */}
        {pagedProgress && (
          <div className="rounded-lg bg-indigo-50 border border-indigo-300 px-2 py-1.5 space-y-1">
            <div className="flex justify-between text-[8.3px] font-extrabold text-indigo-950">
              <span>دریافت چندصفحه‌ای SHZ1M:</span>
              <span>{pagedProgress.got} از {pagedProgress.total} صفحه</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-indigo-200 overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all"
                style={{ width: `${Math.round((pagedProgress.got / pagedProgress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Live Camera Preview */}
        <div className="rounded-xl overflow-hidden bg-slate-900 border border-slate-700 relative aspect-video flex items-center justify-center">
          <video ref={videoRef} playsInline muted className={`w-full h-full object-cover ${camActive ? 'block' : 'hidden'}`} />
          {!camActive && (
            <div className="text-center text-slate-300 px-4 space-y-1">
              <Camera className="w-6 h-6 mx-auto text-teal-400" />
              <div className="text-[9px]">
                {hasDetector
                  ? 'دوربین را روشن کنید یا تصویر QR را بدون وابستگی با رمزگشای داخلی آپلود نمایید'
                  : 'دکمه «از تصویر» با رمزگشای داخلی TypeScript روی فایرفاکس، سافاری و دسکتاپ فعال است'}
              </div>
            </div>
          )}
          {camActive && (
            <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/80 rounded-xl shadow-[0_0_0_999px_rgba(0,0,0,0.28)]" />
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => (camActive ? stopCamera() : startCamera())}
            className={`py-1.5 px-1 rounded-lg font-bold text-[8.5px] flex items-center justify-center gap-1 ${
              camActive ? 'bg-rose-600 text-white' : 'bg-teal-700 hover:bg-teal-800 text-white'
            }`}
          >
            <Camera className="w-3 h-3" /> {camActive ? 'توقف' : 'دوربین'}
          </button>
          <input ref={fileRef} type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            className="py-1.5 px-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-950 font-bold text-[8.5px] flex items-center justify-center gap-1"
          >
            <ImageUp className="w-3 h-3 text-sky-700" /> از تصویر
          </button>
          <button
            onClick={handleClipboardPaste}
            className="py-1.5 px-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[8.5px] flex items-center justify-center gap-1"
          >
            <ClipboardPaste className="w-3 h-3 text-amber-700" /> کلیپ‌بورد
          </button>
        </div>

        {status && <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1 text-[8.3px] text-slate-700 font-semibold">{status}</div>}

        {/* Manual / Pasted Code Fallback */}
        <div className="space-y-1 pt-1 border-t border-slate-100">
          <textarea
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            rows={2}
            dir="ltr"
            placeholder="SHZ1:... یا SHZ1M:1/3:... یا کد Base64..."
            className="w-full rounded-lg border border-slate-300 px-2 py-1 text-[8.2px] font-mono outline-none focus:border-teal-500"
          />
          <button
            onClick={() => deliver(manualText, 'کد دستی')}
            disabled={!manualText.trim()}
            className="w-full py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold disabled:opacity-40"
          >
            ادغام کد در نقشه
          </button>
        </div>
      </div>
    </div>
  );
};
