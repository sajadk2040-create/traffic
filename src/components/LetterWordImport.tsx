import { demoWordImportPreviewImages, demoWordImportPreviewText, demoWordImportSummary } from './letterWordImportSummary';
import React, { useEffect, useId, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { FileUp } from 'lucide-react';
import { DEMO_IMAGE_MAX_COUNT, DEMO_IMAGE_MAX_PIXELS } from '../sim/letterImageDemo';
import { DEMO_DOCX_MAX_BYTES, importDemoWord } from './letterDocxImportModel';
import { applyDemoWordImport, canInsertDemoWord, containsDemoWordImportReferences, demoWordImportImageCounts, demoWordBookmarkConflict } from './letterWordImportCommands';

const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
type Imported = ReturnType<typeof importDemoWord>;
/** Try a local browser decode before committing; this is not full image validation. */
async function validateImportedImages(content: Imported['content']): Promise<boolean> {
  const sources: string[] = [];
  const visit = (items: Imported['content']) => { for (const node of items) { if (node.type === 'image' && typeof node.attrs?.src === 'string') sources.push(node.attrs.src); if (node.content) visit(node.content); } };
  visit(content);
  const results = await Promise.all(sources.map(src => new Promise<boolean>(resolve => {
    const image = new Image(); let settled = false;
    const finish = (valid: boolean) => { if (settled) return; settled = true; clearTimeout(timer); image.onload = null; image.onerror = null; resolve(valid); };
    const timer = window.setTimeout(() => finish(false), 15000);
    image.onload = () => { const valid = image.naturalWidth > 0 && image.naturalHeight > 0 && image.naturalWidth * image.naturalHeight <= DEMO_IMAGE_MAX_PIXELS; if (typeof image.decode === 'function') void image.decode().then(() => finish(valid), () => finish(false)); else finish(valid); };
    image.onerror = () => finish(false); image.src = src;
  })));
  return results.every(Boolean);
}
export function LetterWordImport({ editor }: { editor: Editor }) {
  const [result, setResult] = useState<Imported | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [selectedName, setSelectedName] = useState('');
  const [expandedPreview, setExpandedPreview] = useState(false);
  const [confirmDoc, setConfirmDoc] = useState<PMNode | null>(null);
  const previewId = useId();
  const request = useRef(0), input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { request.current++; }, []);
  const choose = async (file?: File) => {
    const id = ++request.current; setResult(null); setConfirmDoc(null); setMessage(''); setSelectedName(file?.name ?? ''); setExpandedPreview(false);
    if (!file) { setBusy(false); return; }
    if (!file.name.toLowerCase().endsWith('.docx') || !file.size || file.size > DEMO_DOCX_MAX_BYTES) { setBusy(false); setMessage('فایل DOCX با حجم حداکثر ۲ مگابایت انتخاب کنید.'); return; }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request.current !== id) return;
      const parsed = importDemoWord(bytes);
      if (!(await validateImportedImages(parsed.content))) throw new Error('image');
      if (request.current === id) { setResult(parsed); setMessage('فایل خوانده شد؛ روش ورود را انتخاب و هشدارها را بررسی کنید.'); }
    } catch (error) {
      if (request.current === id) setMessage(error instanceof Error && error.message === 'limit' ? 'تعداد بندها یا حجم متن فایل بیش از حد مجاز است.' : error instanceof Error && error.message === 'empty' ? 'فایل متن، تصویر، خط افقی، نشانه یا شکست صفحه قابل‌ورودی ندارد؛ سایر محتوای غیرمتنی منتقل نمی‌شوند.' : error instanceof Error && error.message === 'image' ? 'یکی از تصاویر قابل خواندن نیست؛ ورود انجام نشد و متن فعلی تغییر نکرد.' : 'خواندن DOCX ممکن نشد؛ فایل رمزگذاری‌شده، خیلی بزرگ، خراب یا دارای ساختار پشتیبانی‌نشده پذیرفته نمی‌شود.');
    } finally { if (request.current === id) setBusy(false); }
  };
  const clearFile = () => {
    request.current++; setBusy(false); setSelectedName(''); setResult(null); setConfirmDoc(null); setExpandedPreview(false);
    if (input.current) input.current.value = '';
    setMessage('انتخاب فایل پاک شد؛ متن نامه تغییر نکرد.');
  };
  const apply = (mode: 'insert' | 'replace', expectedDoc: PMNode) => {
    if (!result || editor.isDestroyed) return;
    if (!applyDemoWordImport(editor.view, result.content, mode, expectedDoc)) { setConfirmDoc(null); setMessage('ورود انجام نشد؛ سند یا محل انتخاب تغییر کرده یا پشتیبانی نمی‌شود. دوباره بررسی کنید.'); return; }
    editor.view.focus(); setConfirmDoc(null); setResult(null); setSelectedName(''); if (input.current) input.current.value = ''; setMessage(mode === 'insert' ? 'محتوای Word درج شد؛ با بازگردانی قابل لغو است.' : 'متن نامه با محتوای Word جایگزین شد؛ با بازگردانی قابل لغو است.');
  };
  const referenceBlock = !editor.isDestroyed && containsDemoWordImportReferences(editor.state.doc);
  const imageCounts = result && !editor.isDestroyed ? demoWordImportImageCounts(editor.state.doc, result.content) : null;
  const bookmarkConflict = result && !editor.isDestroyed ? demoWordBookmarkConflict(editor.state.doc, result.content, 'insert') : false;
  const summary = result ? demoWordImportSummary(result.content) : null;
  const preview = result ? demoWordImportPreviewText(result.content, expandedPreview ? 6000 : 600) : null;
  const previewImages = result ? demoWordImportPreviewImages(result.content) : [];
  const validInsertionPoint = !editor.isDestroyed && canInsertDemoWord(editor.state);
  const insertionHelpId = `${previewId}-insert-help`;
  const exceedsImageLimit = !!imageCounts && imageCounts.current + imageCounts.incoming > DEMO_IMAGE_MAX_COUNT;
  return <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><FileUp size={17} aria-hidden="true" />ورود فایل Word آزمایشی</summary>
    <div className="max-w-xl space-y-2 border-t p-2 text-sm">
      <p className="text-xs leading-6 text-slate-600">فقط DOCX تا ۲ مگابایت؛ فایل در مرورگر خوانده می‌شود و به سرور ارسال نمی‌شود. فایل‌های رمزگذاری‌شده، XML غیر UTF‑8 و پرونده‌های نامعتبر پذیرفته نمی‌شوند. برای درج، مکان‌نما یا انتخاب متن را در یک بند سطح اصلی قرار دهید؛ متن انتخاب‌شده جایگزین می‌شود. جایگزینی کل متن تأیید جداگانه دارد و فرستنده، گیرندگان، رونوشت، پیوست و تنظیمات صفحه را تغییر نمی‌دهد.</p>
      <label className="block font-bold">انتخاب فایل Word<input ref={input} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="mt-1 block w-full max-w-full text-sm font-normal" onChange={event => { void choose(event.currentTarget.files?.[0]); }} /></label>
      {selectedName && <div className="flex flex-wrap items-center gap-2 text-xs"><span className="max-w-full break-all">فایل انتخاب‌شده: {selectedName}</span><button type="button" className={button} onClick={clearFile}>پاک‌کردن فایل Word</button></div>}
      {busy && <p role="status">در حال خواندن فایل Word…</p>}
      {result && <><div className="space-y-1 rounded border border-amber-200 bg-amber-50 p-2 text-xs leading-6 text-amber-900" role="status">{result.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>
        <p className="text-xs text-slate-600">{result.content.length} بخش سطح اصلی برای ورود آماده است؛ پیش‌نمایش متنی ساده است و قالب‌بندی و چیدمان نهایی را نشان نمی‌دهد.</p>
        {summary && <div role="group" aria-label="خلاصه محتوای قابل ورود Word" className="rounded border border-slate-200 bg-slate-50 p-2 text-xs leading-6 text-slate-700"><p>شمارش محتوای آماده‌شده است، نه همهٔ محتوای فایل اصلی؛ بندهای داخل جدول و فهرست و بندهای خالی نیز شمرده می‌شوند.</p><ul className="flex flex-wrap gap-x-4">{([
          ['paragraphs', 'بند'], ['headings', 'عنوان'], ['tables', 'جدول'], ['lists', 'فهرست'], ['images', 'تصویر'], ['bookmarks', 'نشانه'], ['pageBreaks', 'شکست صفحه'], ['horizontalRules', 'خط افقی']
        ] as const).filter(([key]) => summary[key] > 0).map(([key, label]) => <li key={key}>{label}: {new Intl.NumberFormat('fa-IR').format(summary[key])}</li>)}</ul></div>}
        {imageCounts && imageCounts.incoming > 0 && <p className="text-xs text-slate-600">تصویر قابل ورود: {imageCounts.incoming}؛ تصویر فعلی نامه: {imageCounts.current}؛ سقف نامه: {DEMO_IMAGE_MAX_COUNT} تصویر.</p>}<div id={previewId} aria-label="پیش‌نمایش متن Word" className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-white p-2 text-xs">{preview?.text}</div>
        {preview?.truncated && <p className="text-xs text-slate-600">ادامهٔ متن در این پیش‌نمایش نمایش داده نشده است؛ محتوای آمادهٔ ورود تغییر نمی‌کند.</p>}
        {(preview?.truncated || expandedPreview) && <button type="button" className={button} aria-expanded={expandedPreview} aria-controls={previewId} onClick={() => setExpandedPreview(value => !value)}>{expandedPreview ? 'نمایش پیش‌نمایش کوتاه' : 'نمایش متن بیشتر'}</button>}
        {previewImages.length > 0 && <section aria-label="پیش‌نمایش تصاویر Word" className="rounded border border-slate-200 bg-slate-50 p-2 text-xs"><p className="mb-2 text-slate-600">تصاویر قابل‌ورود؛ اندازهٔ این پیش‌نمایش با اندازهٔ درج‌شده متفاوت است.</p><ul className="flex flex-wrap gap-2">{previewImages.map((image, index) => <li key={index} className="w-36 max-w-full rounded border bg-white p-1"><img src={image.src} alt={`پیش‌نمایش: ${image.alt}`} className="h-24 w-full object-contain" /><span className="block break-words">{image.alt}</span></li>)}</ul></section>}
        {exceedsImageLimit && <p className="text-xs text-amber-800">درج تصویرهای این فایل همراه تصویرهای فعلی از سقف سه تصویر بیشتر می‌شود؛ ابتدا تصویرها را کم کنید یا در صورت تمایل جایگزینی کل متن را انتخاب کنید.</p>}
        {bookmarkConflict && <p className="text-xs text-amber-800">نام یک نشانهٔ ورودی با متن فعلی تکراری است؛ برای درج، ابتدا نشانهٔ موجود را حذف کنید. جایگزینی کل متن همچنان ممکن است.</p>}
        {referenceBlock && <p className="text-xs text-amber-800">برای جلوگیری از باقی‌ماندن ارجاع نامهٔ جداشده، جایگزینی کل متن تا حذف یا جداکردن ارجاع‌های نامه غیرفعال است؛ درج در محل مجاز همچنان ممکن است.</p>}
        <p id={insertionHelpId} role="status" className={`text-xs leading-6 ${!validInsertionPoint || !editor.state.selection.empty ? 'text-amber-800' : 'text-slate-600'}`}>{!validInsertionPoint ? 'برای درج، مکان‌نما را در یک بند یا عنوان معمولی بدنهٔ اصلی بگذارید یا متن داخل همان بند را انتخاب کنید؛ داخل جدول یا فهرست و در محل نشانه، پیوند نشانه یا ارجاع نامه نمی‌توان درج کرد. متن انتخاب‌شده جایگزین می‌شود.' : editor.state.selection.empty ? 'درج در آخرین محل مکان‌نمای ویرایشگر انجام می‌شود؛ متنی انتخاب نشده است.' : 'بخشی از متن در ویرایشگر انتخاب شده است؛ با درج Word همان بخش جایگزین می‌شود.'}</p>
        <div className="flex flex-wrap gap-2"><button type="button" className={button} aria-describedby={insertionHelpId} disabled={busy || !editor.isEditable || exceedsImageLimit || bookmarkConflict || !validInsertionPoint} onMouseDown={event => event.preventDefault()} onClick={() => apply('insert', editor.state.doc)}>درج محتوای Word در محل انتخاب</button><button type="button" className={button} disabled={busy || !editor.isEditable || referenceBlock} onMouseDown={event => event.preventDefault()} onClick={() => setConfirmDoc(editor.state.doc)}>جایگزینی کل متن با Word</button></div>
        {confirmDoc && <div role="group" aria-label="تأیید جایگزینی متن نامه" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-2"><p className="text-xs leading-6 text-amber-900">کل متن فعلی نامه، شامل جدول، تصویر و نشانه‌ها، جایگزین می‌شود. گیرندگان انتخاب‌شده تغییر نمی‌کنند، اما نام‌های نوشته‌شده در متن ممکن است حذف شوند؛ تطابق آنها را بازبینی کنید. این تغییر با بازگردانی قابل لغو است. ادامه می‌دهید؟</p><div className="flex flex-wrap gap-2"><button type="button" className={button} onMouseDown={event => event.preventDefault()} onClick={() => apply('replace', confirmDoc)}>تأیید جایگزینی متن</button><button type="button" className={button} onClick={() => setConfirmDoc(null)}>انصراف از جایگزینی</button></div></div>}
      </>}
      <p role="status" className="text-xs leading-6 text-slate-700">{message}</p>
    </div>
  </details>;
}
