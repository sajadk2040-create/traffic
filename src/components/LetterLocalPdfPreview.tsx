import React, { useEffect, useRef, useState } from 'react';
import { AnnotationMode, GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type PDFDocumentLoadingTask, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
const MAX_PAGES = 200, MAX_SIDE = 2048, MAX_PIXELS = 4_000_000, TIMEOUT_MS = 20_000;
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:text-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';

/** Rasterizes one page of a user-selected local PDF; no links, forms or scripts are exposed. */
export function LetterLocalPdfPreview({ file, close }: { file: File; close: () => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null), [pageNumber, setPageNumber] = useState(1), [scale, setScale] = useState(1);
  const [error, setError] = useState(''), [status, setStatus] = useState('در حال آماده‌سازی فایل…'), [limited, setLimited] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false, passwordRequired = false, task: PDFDocumentLoadingTask | null = null;
    const timer = window.setTimeout(() => { if (!cancelled) { cancelled = true; setError('آماده‌سازی PDF بیش از حد طول کشید؛ پیش‌نمایش متوقف شد.'); setStatus(''); if (task) void task.destroy().catch(() => {}); } }, TIMEOUT_MS);
    (async () => {
      try {
        const bytes = await file.arrayBuffer(); if (cancelled) return;
        task = getDocument({ data: new Uint8Array(bytes), useWorkerFetch: false, useWasm: false, disableFontFace: true, useSystemFonts: false, enableXfa: false, stopAtErrors: true, maxImageSize: MAX_PIXELS, canvasMaxAreaInBytes: MAX_PIXELS * 4 });
        task.onPassword = () => { if (cancelled) return; passwordRequired = true; setError('پیش‌نمایش PDF رمزدار در این نمونه پشتیبانی نمی‌شود.'); setStatus(''); void task?.destroy().catch(() => {}); };
        const loaded = await task.promise; if (cancelled) return;
        if (loaded.numPages < 1 || loaded.numPages > MAX_PAGES) { setError(`فایل باید بین ۱ تا ${fa(MAX_PAGES)} صفحه داشته باشد.`); setStatus(''); void task.destroy().catch(() => {}); return; }
        window.clearTimeout(timer); setPdf(loaded); setStatus('');
      } catch { if (!cancelled && !passwordRequired) { setError('فایل PDF قابل نمایش نیست یا آسیب دیده است.'); setStatus(''); } }
      finally { window.clearTimeout(timer); }
    })();
    return () => { cancelled = true; window.clearTimeout(timer); if (task) void task.destroy().catch(() => {}); };
  }, [file]);
  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let cancelled = false, render: RenderTask | null = null, page: PDFPageProxy | null = null;
    setStatus('در حال نمایش صفحه…'); setError(''); setLimited(false);
    const timer = window.setTimeout(() => { if (!cancelled) { cancelled = true; render?.cancel(); setError('نمایش صفحه بیش از حد طول کشید؛ پیش‌نمایش متوقف شد.'); setStatus(''); } }, TIMEOUT_MS);
    (async () => {
      try {
        page = await pdf.getPage(pageNumber); if (cancelled || !canvas.current) return;
        const base = page.getViewport({ scale: 1 });
        if (!Number.isFinite(base.width) || !Number.isFinite(base.height) || base.width <= 0 || base.height <= 0) throw new Error('Invalid page size');
        const safeScale = Math.min(scale, MAX_SIDE / base.width, MAX_SIDE / base.height, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
        if (!Number.isFinite(safeScale) || safeScale <= 0) throw new Error('Invalid scale');
        const size = page.getViewport({ scale: safeScale });
        const element = canvas.current; element.width = Math.max(1, Math.floor(size.width)); element.height = Math.max(1, Math.floor(size.height));
        setLimited(safeScale < scale - .001);
        render = page.render({ canvas: element, viewport: size, annotationMode: AnnotationMode.DISABLE });
        await render.promise; if (!cancelled) setStatus('');
      } catch { if (!cancelled) { setError('این صفحه قابل نمایش نیست.'); setStatus(''); } }
      finally { window.clearTimeout(timer); }
    })();
    return () => { cancelled = true; window.clearTimeout(timer); render?.cancel(); page?.cleanup(); };
  }, [pdf, pageNumber, scale]);
  return <section aria-label="پیش‌نمایش PDF پیوست" className="mb-3 rounded-xl border border-teal-200 bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h6 className="break-all text-sm font-bold">پیش‌نمایش محلی: {file.name}</h6><button type="button" className={button} onClick={close}>بستن پیش‌نمایش PDF</button></div>
    <p className="mt-1 text-xs leading-6 text-slate-600">نمایش فقط‌خواندنی و محلی است. فرم‌ها، پیوندها، یادداشت‌ها و محتوای فعال اجرا یا نمایش داده نمی‌شوند؛ شکل بعضی قلم‌ها یا تصویرهای بزرگ ممکن است دقیق نباشد. فایل اصلی تغییر نمی‌کند.</p>
    {pdf && <><div className="my-2 flex flex-wrap items-center gap-1"><button type="button" className={button} disabled={pageNumber <= 1} onClick={() => setPageNumber(value => value - 1)}>صفحه قبل</button><span className="text-sm" aria-live="polite">صفحه {fa(pageNumber)} از {fa(pdf.numPages)}</span><button type="button" className={button} disabled={pageNumber >= pdf.numPages} onClick={() => setPageNumber(value => value + 1)}>صفحه بعد</button><button type="button" className={button} disabled={scale <= .5} aria-label="کوچک‌نمایی PDF" onClick={() => setScale(value => Math.max(.5, value - .25))}>−</button><span aria-live="polite" className="text-sm">{fa(Math.round(scale * 100))}٪</span><button type="button" className={button} disabled={scale >= 2} aria-label="بزرگ‌نمایی PDF" onClick={() => setScale(value => Math.min(2, value + .25))}>+</button></div><div tabIndex={0} aria-label="ناحیه پیمایش PDF" className="max-h-[50vh] overflow-auto rounded border bg-slate-100 p-2"><canvas key={`${pageNumber}:${scale}`} ref={canvas} role="img" aria-label={`تصویر صفحه ${fa(pageNumber)} PDF`} className="mx-auto bg-white shadow-sm">نمایش تصویر صفحه پشتیبانی نمی‌شود.</canvas></div></>}
    {limited && <p className="text-xs text-amber-800">برای محدودکردن مصرف حافظه، وضوح این صفحه کاهش داده شد.</p>}
    {status && <p role="status" className="text-xs text-slate-700">{status}</p>}{error && <p role="alert" className="text-sm text-amber-800">{error}</p>}
  </section>;
}
