import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { FileText } from 'lucide-react';
import { demoLetterDocumentFromText } from './letterEditorSchema';
import { decodeDemoPlainText, DEMO_TEXT_FILE_MAX_BYTES, exportDemoPlainText } from './letterPlainTextDemo';

const control = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
export function LetterPlainTextDemo({ editor }: { editor: Editor }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const request = useRef(0), input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { request.current++; }, []);
  const choose = async (file: File | undefined) => {
    const id = ++request.current; setText(null); setNotice('');
    if (!file) { setBusy(false); return; }
    if (!file.name.toLowerCase().endsWith('.txt') || !file.size || file.size > DEMO_TEXT_FILE_MAX_BYTES) { setBusy(false); setNotice('فایل متنی با پسوند txt و حجم حداکثر ۲۵۶ کیلوبایت انتخاب کنید.'); return; }
    setBusy(true);
    try { const decoded = decodeDemoPlainText(new Uint8Array(await file.arrayBuffer())); if (request.current === id) { setText(decoded); setNotice('فایل خوانده شد؛ برای درج، محل دلخواه را در متن انتخاب کنید.'); } }
    catch (error) { if (request.current === id) setNotice(error instanceof Error && error.message === 'lines' ? 'فایل بیش از ۲٬۰۰۰ خط دارد.' : 'فایل باید متن UTF‑8 معتبر و بدون نویسه‌های کنترلی نامجاز باشد.'); }
    finally { if (request.current === id) setBusy(false); }
  };
  const insert = () => {
    if (text === null || editor.isDestroyed) return;
    const blocks = demoLetterDocumentFromText(text).content ?? [];
    editor.view.dispatch(closeHistory(editor.state.tr));
    const inserted = editor.chain().focus().insertContent(blocks).run();
    editor.view.dispatch(closeHistory(editor.state.tr));
    if (!inserted) { setNotice('درج متن در محل انتخاب‌شده ممکن نشد.'); return; }
    setText(null); if (input.current) input.current.value = ''; setNotice('متن در پیش‌نویس نمونه درج شد؛ با بازگردانی قابل لغو است.');
  };
  const download = () => {
    let url = '';
    try { url = URL.createObjectURL(new Blob([exportDemoPlainText(editor.state.doc)], { type: 'text/plain;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = 'letter-sample.txt'; document.body.appendChild(link); link.click(); link.remove(); setNotice('دریافت فایل متن ساده آغاز شد.'); }
    catch { setNotice('دریافت فایل ممکن نشد.'); }
    finally { if (url) window.setTimeout(() => URL.revokeObjectURL(url), 60_000); }
  };
  return <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><FileText size={17} aria-hidden="true" />ورود و خروج متن ساده</summary><div className="max-w-xl space-y-2 border-t p-2 text-sm">
    <p className="text-xs leading-6 text-slate-600">فقط فایل آزمایشی TXT با کدگذاری UTF‑8 پذیرفته می‌شود؛ فایل به سرور ارسال نمی‌شود. خط‌ها به بندهای جدا تبدیل می‌شوند؛ در محل انتخاب‌شده درج و متن انتخابی جایگزین می‌شود. سقف فایل ۲٬۰۰۰ خط است. خروجی فقط متن است: تصویر، رنگ، قالب، ساختار جدول، نشانه‌ها، فهرست پویای Word و صفحه‌بندی حفظ نمی‌شوند. این امکان ورود یا خروج Word و PDF نیست.</p>
    <label className="block font-bold">انتخاب فایل متن ساده<input ref={input} type="file" accept=".txt,text/plain" className="mt-1 block w-full max-w-full text-sm font-normal" onChange={event => { void choose(event.currentTarget.files?.[0]); }} /></label>
    <div className="flex flex-wrap gap-2"><button type="button" className={control} disabled={busy || text === null} onMouseDown={event => event.preventDefault()} onClick={insert}>درج متن فایل</button><button type="button" className={control} onClick={download}>دریافت متن نامه</button></div>
    {busy && <p role="status">در حال خواندن فایل…</p>}<p role="status" className="text-xs leading-6 text-slate-700">{notice}</p>
  </div></details>;
}
