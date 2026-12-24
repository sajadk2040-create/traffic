import React, { useEffect, useState } from 'react';
import { demoZipIndex, DemoZipIndexError, type DemoZipEntry } from '../sim/letterZipIndexDemo';
const fa = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:text-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
const PAGE = 50;
export function LetterLocalZipPreview({ file, close }: { file: File; close: () => void }) {
  const [entries, setEntries] = useState<DemoZipEntry[] | null>(null), [error, setError] = useState(''), [page, setPage] = useState(0);
  useEffect(() => {
    let active = true;
    file.arrayBuffer().then(data => { if (!active) return; try { setEntries(demoZipIndex(new Uint8Array(data))); } catch (err) { setError(err instanceof DemoZipIndexError ? err.message : 'خواندن فهرست ZIP ممکن نشد.'); } }).catch(() => { if (active) setError('خواندن فایل ZIP ممکن نشد.'); });
    return () => { active = false; };
  }, [file]);
  const start = page * PAGE, shown = entries?.slice(start, start + PAGE) ?? [];
  return <section aria-label="فهرست محلی ZIP" className="mb-3 rounded-xl border border-teal-200 bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h6 className="break-all text-sm font-bold">فهرست محلی: {file.name}</h6><button type="button" className={button} onClick={close}>بستن فهرست ZIP</button></div>
    <p className="mt-1 text-xs leading-6 text-slate-600">فقط اطلاعات فهرست فایل خوانده می‌شود؛ هیچ محتوایی استخراج، باز، اجرا یا ارسال نمی‌شود. نام‌ها و حجم‌ها ادعای فایل هستند و صحت یا امنیتشان بررسی نشده است. ZIP64 و ZIP چندبخشی پشتیبانی نمی‌شوند.</p>
    {!entries && !error && <p role="status" className="text-sm">در حال خواندن فهرست…</p>}{error && <p role="alert" className="text-sm text-amber-800">{error}</p>}
    {entries && <><p className="mt-2 text-sm font-bold">{fa(entries.length)} مورد در فهرست</p>{entries.some(item => item.unsafeName || item.encrypted || item.uncertainEncoding) && <p className="text-xs leading-6 text-amber-800">برخی نام‌ها نیازمند بررسی، رمزگذاری‌شده یا دارای کدگذاری نامشخص‌اند؛ هیچ موردی استخراج نشده است.</p>}
      {entries.length ? <><ul aria-label="محتویات ZIP" className="mt-2 max-h-[40vh] space-y-1 overflow-auto rounded border bg-slate-50 p-2">{shown.map((entry, index) => <li key={start + index} className="rounded border bg-white p-2 text-xs"><bdi dir="auto" className="block break-all font-bold">{entry.name}</bdi><p className="mt-1 leading-5 text-slate-600">{entry.directory ? 'پوشه' : 'فایل'} · حجم اعلام‌شده: {fa(entry.size)} بایت · فشرده: {fa(entry.compressedSize)} بایت{entry.encrypted ? ' · رمزگذاری‌شده' : ''}{entry.unsafeName ? ' · نام نیازمند بررسی' : ''}{entry.uncertainEncoding ? ' · نام ممکن است دقیق نباشد' : ''}</p></li>)}</ul><div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" className={button} disabled={page === 0} onClick={() => setPage(value => value - 1)}>موارد قبلی</button><span className="text-xs" aria-live="polite">{fa(start + 1)} تا {fa(start + shown.length)} از {fa(entries.length)}</span><button type="button" className={button} disabled={start + PAGE >= entries.length} onClick={() => setPage(value => value + 1)}>موارد بعدی</button></div></> : <p className="mt-2 text-sm">فهرست ZIP خالی است.</p>}</>}
  </section>;
}
