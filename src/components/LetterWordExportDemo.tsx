import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { FileDown } from 'lucide-react';
import { demoPageLayoutKey, normalizeDemoPageLayout, type DemoPageLayout } from '../sim/letterPageLayoutDemo';
import { demoLetterIdentifier } from '../sim/letterIdentifierDemo';
import { demoWordSnapshotCurrent } from './letterWordExportFreshness';

const control = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
type Prepared = { blob: Blob; warnings: string[]; doc: ProseMirrorNode; layoutKey: string; letterId: string | null; cc: string; sender: string };
export function LetterWordExportDemo({ editor, pageLayout, letterId, cc, sender }: { editor: Editor; pageLayout: DemoPageLayout; letterId: string | null; cc: string; sender: string }) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const request = useRef(0), layoutRef = useRef(pageLayout), idRef = useRef(letterId), ccRef = useRef(cc), senderRef = useRef(sender);
  layoutRef.current = pageLayout; idRef.current = letterId; ccRef.current = cc; senderRef.current = sender;
  useEffect(() => () => { request.current++; }, []);
  const stale = !!prepared && (!demoWordSnapshotCurrent(prepared, editor.state.doc, pageLayout) || prepared.letterId !== letterId || prepared.cc !== cc || prepared.sender !== sender);
  const prepare = async () => {
    const id = ++request.current, doc = editor.state.doc, layout = normalizeDemoPageLayout(pageLayout), layoutKey = demoPageLayoutKey(layout), snapshotId = letterId, snapshotCc = cc, snapshotSender = sender, validId = demoLetterIdentifier(letterId);
    setPrepared(null); setBusy(true); setNotice('');
    try {
      const { makeDemoWordBlob } = await import('./letterWordExportDemo');
      const result = await makeDemoWordBlob(doc, layout, validId ? { id: validId, preparedAt: new Date().toISOString() } : undefined, snapshotCc, snapshotSender);
      if (request.current !== id || editor.isDestroyed) return;
      if (snapshotId !== idRef.current || snapshotCc !== ccRef.current || snapshotSender !== senderRef.current || !demoWordSnapshotCurrent({ doc, layoutKey }, editor.state.doc, layoutRef.current)) { setNotice('متن، فرستنده، رونوشت یا تنظیمات صفحه هنگام آماده‌سازی تغییر کرد؛ دوباره آماده کنید.'); return; }
      setPrepared({ ...result, warnings: validId ? result.warnings : [...result.warnings, 'شناسه فرضی معتبر موجود نیست و در خروجی درج نشد.'], doc, layoutKey, letterId: snapshotId, cc: snapshotCc, sender: snapshotSender }); setNotice('فایل آماده است؛ محدودیت‌ها را بخوانید و سپس دریافت کنید.');
    } catch { if (request.current === id) setNotice('آماده‌سازی فایل Word ممکن نشد.'); }
    finally { if (request.current === id) setBusy(false); }
  };
  const download = () => {
    if (!prepared || prepared.letterId !== idRef.current || prepared.cc !== ccRef.current || prepared.sender !== senderRef.current || !demoWordSnapshotCurrent(prepared, editor.state.doc, layoutRef.current)) { setNotice('متن، فرستنده، رونوشت یا تنظیمات صفحه تغییر کرده است؛ دوباره فایل را آماده کنید.'); return; }
    let url = '';
    try { url = URL.createObjectURL(prepared.blob); const link = document.createElement('a'); link.href = url; link.download = 'sample-letter.docx'; document.body.appendChild(link); link.click(); link.remove(); setNotice('دریافت فایل Word آزمایشی آغاز شد.'); }
    catch { setNotice('دریافت فایل ممکن نشد.'); }
    finally { if (url) window.setTimeout(() => URL.revokeObjectURL(url), 60_000); }
  };
  return <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><FileDown size={17} aria-hidden="true" />خروجی Word آزمایشی</summary><div className="max-w-xl space-y-2 border-t p-2 text-sm">
    <p className="text-xs leading-6 text-slate-600">فایل DOCX به‌صورت محلی ساخته می‌شود و به سرور ارسال نمی‌شود. تنظیمات صفحه، سربرگ و پانوشت متنی، متن، برخی قالب‌های پایه، فهرست‌های ساده و تصاویر PNG و JPEG پشتیبانی‌شده منتقل می‌شوند؛ تصاویر فقط از نظر ساختار اولیه و ابعاد بررسی می‌شوند، نه سلامت کامل. اگر شماره صفحه فعال باشد، محاسبه و به‌روزرسانی آن به Word یا برنامه مقصد بستگی دارد. اجزای قالب ساختاریافته نامه مانند مخاطب، نام و شعار سربرگ، مشخصات ثبت، و امضاکننده به این خروجی منتقل نمی‌شوند. فرستنده جدا از امضاکننده با اندازه ۱۴ پوینت ضخیم و رونوشت با اندازه ۱۲ پوینت پس از متن منتقل می‌شوند؛ متن و عنوان‌های تکراری احتمالی را بازبینی کنید. اگر شناسه فرضی معتبر باشد، در انتهای فایل همراه با وضعیت فاقد امضا و زمان تهیه فایل درج می‌شود؛ این زمان، زمان چاپ نیست و متن بعداً ممکن است تغییر کند. شماره‌های متصل به نامه در Word فقط متن‌اند و پیوند فعال ندارند. این تبدیل کامل نیست و باید در Word بررسی شود. ورود محدود DOCX در بخش «ابزارها و فایل» در دسترس است؛ خروجی PDF هنوز فراهم نیست.</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={control} disabled={busy} onClick={() => { void prepare(); }}>آماده‌سازی و بررسی محدودیت‌ها</button><button type="button" className={control} disabled={busy || !prepared || stale} onClick={download}>دریافت Word آزمایشی</button></div>
    {busy && <p role="status">در حال آماده‌سازی…</p>}{stale && <p role="status" className="font-bold text-amber-800">متن، فرستنده، رونوشت یا تنظیمات صفحه تغییر کرده است؛ برای دریافت، فایل را دوباره آماده کنید.</p>}
    {prepared && !stale && <div><p className="font-bold">محدودیت‌های خروجی:</p><ul className="list-disc space-y-1 pr-5 text-xs leading-6 text-amber-900">{prepared.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></div>}
    <p role="status" className="text-xs leading-6 text-slate-700">{notice}</p>
  </div></details>;
}
