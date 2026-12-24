import React, { useEffect, useState } from 'react';
import { DEMO_DOCX_MAX_BYTES, importDemoWord } from './letterDocxImportModel';
import { demoWordImportPreviewText, demoWordImportSummary } from './letterWordImportSummary';

const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
type Preview = { text: string; truncated: boolean; warnings: string[]; images: number; tables: number };
/** Limited plain text preview; no content is applied to the current letter. */
export function LetterLocalWordPreview({ file, close }: { file: File; close: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null), [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    if (!file.size || file.size > DEMO_DOCX_MAX_BYTES) { setError('برای پیش‌نمایش، فایل DOCX باید حداکثر ۲ مگابایت و غیرخالی باشد.'); return () => { active = false; }; }
    file.arrayBuffer().then(bytes => {
      if (!active) return;
      try {
        const result = importDemoWord(new Uint8Array(bytes)), text = demoWordImportPreviewText(result.content, 6000), summary = demoWordImportSummary(result.content);
        if (active) setPreview({ ...text, warnings: result.warnings, images: summary.images, tables: summary.tables });
      } catch (err) {
        if (active) setError(err instanceof Error && err.message === 'empty' ? 'این فایل محتوای قابل‌نمایش در پیش‌نمایش محدود ندارد.' : err instanceof Error && err.message === 'limit' ? 'حجم متن یا تعداد بخش‌های فایل بیش از حد مجاز است.' : 'خواندن DOCX ممکن نشد؛ فایل رمزدار، خراب یا دارای ساختار پشتیبانی‌نشده قابل نمایش نیست.');
      }
    }).catch(() => { if (active) setError('خواندن فایل DOCX ممکن نشد.'); });
    return () => { active = false; };
  }, [file]);
  return <section aria-label="پیش‌نمایش Word پیوست" className="mb-3 rounded-xl border border-teal-200 bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h6 className="break-all text-sm font-bold">پیش‌نمایش محلی: {file.name}</h6><button type="button" className={button} onClick={close}>بستن پیش‌نمایش Word</button></div>
    <p className="mt-1 text-xs leading-6 text-slate-600">این پیش‌نمایش فقط بخشی از متن قابل‌خواندن DOCX را نشان می‌دهد، نه چیدمان و قالب واقعی Word. تصاویر به‌صورت برچسب و جدول‌ها به‌صورت متن نمایش داده می‌شوند؛ پیوندها، میدان‌ها و محتوای فعال اجرا نمی‌شوند. فایل فقط محلی خوانده می‌شود و متن نامه تغییر نمی‌کند.</p>
    {!preview && !error && <p role="status" className="text-sm">در حال خواندن فایل…</p>}{error && <p role="alert" className="text-sm text-amber-800">{error}</p>}
    {preview && <><div tabIndex={0} aria-label="متن محدود Word" className="mt-2 max-h-[45vh] overflow-auto whitespace-pre-wrap break-words rounded border bg-white p-3 text-sm leading-7">{preview.text || 'متن قابل نمایش یافت نشد.'}</div>{preview.truncated && <p className="mt-1 text-xs text-amber-800">متن پیش‌نمایش به ۶۰۰۰ نویسه محدود شده است.</p>}
      <p className="mt-1 text-xs text-slate-600">تصویرهای شناسایی‌شده: {new Intl.NumberFormat('fa-IR').format(preview.images)} · جدول‌های شناسایی‌شده: {new Intl.NumberFormat('fa-IR').format(preview.tables)}؛ شمارش فقط محتوای پشتیبانی‌شده را شامل می‌شود.</p>
      {preview.warnings.length > 0 && <details className="mt-2 rounded border bg-amber-50 p-2 text-xs leading-6 text-amber-900"><summary className="min-h-[44px] cursor-pointer font-bold">محدودیت‌ها و هشدارهای فایل ({new Intl.NumberFormat('fa-IR').format(preview.warnings.length)})</summary><ul className="list-disc pr-5">{preview.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
    </>}
  </section>;
}
