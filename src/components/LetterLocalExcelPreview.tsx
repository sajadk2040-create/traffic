import React, { useEffect, useId, useState } from 'react';
import { DEMO_XLSX_MAX_BYTES, previewDemoXlsx, type DemoXlsxPreview } from './letterXlsxPreviewModel';

const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
/** This intentionally does not evaluate formulas or allow editing. */
export function LetterLocalExcelPreview({ file, close }: { file: File; close: () => void }) {
  const [preview, setPreview] = useState<DemoXlsxPreview | null>(null), [error, setError] = useState(''), [sheetIndex, setSheetIndex] = useState(0);
  const id = useId();
  useEffect(() => {
    let active = true;
    if (!file.size || file.size > DEMO_XLSX_MAX_BYTES) { setError('برای پیش‌نمایش، فایل XLSX باید غیرخالی و حداکثر ۲ مگابایت باشد.'); return () => { active = false; }; }
    file.arrayBuffer().then(data => {
      if (!active) return;
      try { const result = previewDemoXlsx(new Uint8Array(data)); if (active) setPreview(result); }
      catch (err) { if (active) setError(err instanceof Error && err.message === 'limit' ? 'فایل از محدودیت محتوا یا تعداد بخش‌های پیش‌نمایش فراتر است.' : err instanceof Error && err.message === 'empty' ? 'برگهٔ قابل نمایش یافت نشد.' : 'خواندن XLSX ممکن نشد؛ فایل رمزدار، خراب یا ساختار آن پشتیبانی‌نشده است.'); }
    }).catch(() => { if (active) setError('خواندن فایل XLSX ممکن نشد.'); });
    return () => { active = false; };
  }, [file]);
  const sheet = preview?.sheets[sheetIndex];
  return <section aria-label="پیش‌نمایش Excel پیوست" className="mb-3 rounded-xl border border-teal-200 bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h6 className="break-all text-sm font-bold">پیش‌نمایش محلی: {file.name}</h6><button type="button" className={button} onClick={close}>بستن پیش‌نمایش Excel</button></div>
    <p className="mt-1 text-xs leading-6 text-slate-600">فقط‌خواندنی و محدود به حداکثر ۸ برگهٔ قابل‌نمایش، ۵۰ ردیف و ۱۲ ستون است. قالب، سلول‌های ادغام‌شده، تاریخ و ویژگی‌های پیشرفته ممکن است متفاوت باشند و ردیف‌ها و ستون‌های پنهان ممکن است دیده شوند. فرمول‌ها فقط متن‌اند و محاسبه نمی‌شوند؛ پیوندهای بیرونی و محتوای فعال باز یا اجرا نمی‌شوند. فایل اصلی تغییر نمی‌کند.</p>
    {!preview && !error && <p role="status" className="text-sm">در حال خواندن فایل…</p>}{error && <p role="alert" className="text-sm text-amber-800">{error}</p>}
    {preview && sheet && <><label htmlFor={id} className="mt-2 block text-sm font-bold">انتخاب برگه</label><select id={id} className="min-h-[44px] max-w-full rounded border bg-white p-2 text-sm" value={sheetIndex} onChange={event => setSheetIndex(Number(event.currentTarget.value))}>{preview.sheets.map((value, index) => <option key={index} value={index}>{value.name}</option>)}</select>
      {preview.omittedSheets && <p className="text-xs text-amber-800">برخی برگه‌ها به دلیل پنهان‌بودن یا محدودیت تعداد نشان داده نمی‌شوند.</p>}{sheet.truncated && <p className="text-xs text-amber-800">بخشی از سلول‌ها یا متن سلول‌ها در این پیش‌نمایش محدود حذف شده‌اند.</p>}{sheet.hasFormula && <p className="text-xs text-amber-800">فرمول‌ها به‌صورت متن نمایش داده می‌شوند؛ نتیجهٔ محاسبه نمایش داده نمی‌شود.</p>}
      {sheet.rows.length ? <div tabIndex={0} aria-label="جدول قابل پیمایش Excel" className="mt-2 max-h-[45vh] overflow-auto rounded border bg-white"><table dir="ltr" className="border-collapse text-left text-xs"><caption className="sr-only">پیش‌نمایش محدود {sheet.name}</caption><thead><tr><th className="border bg-slate-100 p-2" scope="col">ردیف</th>{sheet.rows[0].map((_, index) => <th className="min-w-28 border bg-slate-100 p-2" scope="col" key={index}>{String.fromCharCode(65 + index)}</th>)}</tr></thead><tbody>{sheet.rows.map((row, rowIndex) => <tr key={rowIndex}><th scope="row" className="border bg-slate-100 p-2">{fa(rowIndex + 1)}</th>{row.map((cell, colIndex) => <td key={colIndex} dir="auto" className="max-w-72 whitespace-pre-wrap break-words border p-2">{cell}</td>)}</tr>)}</tbody></table></div> : <p className="mt-2 text-sm">در محدودهٔ پیش‌نمایش سلولی وجود ندارد.</p>}</>}
  </section>;
}
