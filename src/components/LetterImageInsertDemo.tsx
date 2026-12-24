import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { ImagePlus } from 'lucide-react';
import { LetterImageDescription } from './LetterImageDescription';
import { LetterImageWidth } from './LetterImageWidth';
import { LetterImageHeight } from './LetterImageHeight';
import { LetterImageCrop } from './LetterImageCrop';
import { demoImageAlignment, setDemoImageAlignment, type DemoImageAlignment } from './letterImageAlignment';
import { replaceDemoSelectedImage, sameDemoImageTarget, selectedDemoImage, type DemoImageTarget } from './letterImageReplace';
import { isDemoFloatingPosition } from './letterFloatingImageGeometry';
import { countDemoLetterImages, DEMO_IMAGE_MAX_COUNT, DEMO_IMAGE_MAX_PIXELS, demoImageDataUrlAllowed, demoImageFileAllowed } from '../sim/letterImageDemo';

const control = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
function inspectImage(file: File): Promise<boolean> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file), image = new window.Image();
    image.onload = () => { const pixels = image.naturalWidth * image.naturalHeight; URL.revokeObjectURL(url); resolve(pixels > 0 && pixels <= DEMO_IMAGE_MAX_PIXELS); };
    image.onerror = () => { URL.revokeObjectURL(url); resolve(false); };
    image.src = url;
  });
}
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error('read')); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read')); reader.readAsDataURL(file); });
}
export function LetterImageInsertDemo({ editor }: { editor: Editor }) {
  const [imageData, setImageData] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const request = useRef(0), fileInput = useRef<HTMLInputElement>(null), replacementTarget = useRef<DemoImageTarget | null>(null);
  useEffect(() => () => { request.current++; }, []);
  const imageCount = countDemoLetterImages(editor.getJSON());
  const selectedImage = editor.isDestroyed ? null : selectedDemoImage(editor.view);
  const choose = async (file: File | undefined) => {
    const id = ++request.current; replacementTarget.current = editor.isDestroyed ? null : selectedDemoImage(editor.view); setImageData(null); setNotice('');
    if (!file) { setBusy(false); return; }
    if (!demoImageFileAllowed(file.type, file.size)) { setBusy(false); setNotice('تصویر PNG، JPEG یا WebP با حجم حداکثر ۲ مگابایت انتخاب کنید.'); return; }
    setBusy(true);
    try {
      if (!(await inspectImage(file))) { if (request.current === id) setNotice('تصویر قابل خواندن نیست یا ابعاد آن بیش از حد مجاز است.'); return; }
      const data = await readImage(file);
      if (request.current === id) { if (demoImageDataUrlAllowed(data)) setImageData(data); else setNotice('خواندن تصویر نمونه ممکن نشد.'); }
    } catch { if (request.current === id) setNotice('خواندن تصویر نمونه ممکن نشد.'); }
    finally { if (request.current === id) setBusy(false); }
  };
  return <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><ImagePlus size={17} aria-hidden="true" />تصویر در متن</summary><div className="max-w-xl space-y-2 border-t p-2 text-sm">
    <p className="text-xs leading-6 text-slate-600">فقط تصاویر آزمایشی بدون اطلاعات حساس انتخاب کنید. تصویر داخل پیش‌نویس و صرفاً در حافظه این صفحه می‌ماند؛ پیوست نامه نیست و با بازخوانی صفحه از بین می‌رود. هر تصویر حداکثر ۲ مگابایت و هر نامه حداکثر ۳ تصویر. تصویر را در مسیر متن بکشید یا پس از انتخاب با دکمه‌های بالا و پایین جابه‌جا کنید. برای تغییر اندازه، دستگیره گوشه را بکشید. با انتخاب تصویر در سطح اصلی می‌توان آن را شناور کرد و با دستگیره یا کلیدهای جهت حرکت داد؛ تصویر روی متن قرار می‌گیرد، در حالت شناور اندازه از گوشه پایین راست تغییر می‌کند و راهنما و چسبندگی از سربرگ نمایش تنظیم می‌شوند و صفحه‌بندی Word ممکن است جای آن را تغییر دهد.</p>
    <p className="text-xs leading-6 text-slate-600">برای جایگزینی، ابتدا تصویر را انتخاب کنید، سپس فایل و توضیح جدید را وارد کنید؛ برای درج تصویر جدید، مکان‌نما را در متن بگذارید. عرض و موقعیت ثبت‌شده حفظ می‌شوند؛ با تغییر نسبت تصویر، ارتفاع و جای نمایش شناور ممکن است تغییر کند. فرمت WebP در خروجی Word پشتیبانی نمی‌شود.</p>
    <label className="block font-bold">انتخاب تصویر PNG، JPEG یا WebP<input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="mt-1 block w-full max-w-full text-sm font-normal" onChange={event => { void choose(event.currentTarget.files?.[0]); }} /></label>
    <label className="block font-bold">توضیح تصویر برای دسترس‌پذیری<input maxLength={120} value={description} onChange={event => setDescription(event.currentTarget.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border p-2 font-normal" placeholder="توضیح کوتاه تصویر نمونه" /></label>
    <button type="button" className={control} disabled={busy || !imageData || !description.trim() || imageCount >= DEMO_IMAGE_MAX_COUNT || editor.isActive('image')} onMouseDown={event => event.preventDefault()} onClick={() => { if (!imageData || !demoImageDataUrlAllowed(imageData) || !description.trim() || editor.isActive('image') || countDemoLetterImages(editor.getJSON()) >= DEMO_IMAGE_MAX_COUNT) return; const inserted = editor.chain().focus().setImage({ src: imageData, alt: description.trim(), width: 320 }).run(); if (!inserted) { setNotice('در این محل درج تصویر ممکن نشد.'); return; } setImageData(null); setDescription(''); if (fileInput.current) fileInput.current.value = ''; setNotice('تصویر به متن نمونه افزوده شد؛ هنوز ذخیره دائمی نشده است.'); }}>درج در متن</button>
    {editor.isActive('image') && <button type="button" className={control} disabled={busy || !imageData || !description.trim() || !sameDemoImageTarget(editor.view, replacementTarget.current)} onMouseDown={event => event.preventDefault()} onClick={() => {
      if (!imageData || !replaceDemoSelectedImage(editor.view, replacementTarget.current, imageData, description)) { setNotice('تصویر انتخاب‌شده تغییر کرده است؛ دوباره تصویر و فایل را انتخاب کنید.'); return; }
      editor.view.focus(); replacementTarget.current = null; setImageData(null); setDescription(''); if (fileInput.current) fileInput.current.value = ''; setNotice('تصویر نمونه جایگزین شد؛ با بازگردانی قابل لغو است.');
    }}>جایگزینی تصویر انتخاب‌شده</button>}
    {imageData && editor.isActive('image') && !sameDemoImageTarget(editor.view, replacementTarget.current) && <p role="status" className="text-xs leading-6 text-amber-800">برای جایگزینی، پس از انتخاب تصویر فعلی دوباره فایل را انتخاب کنید.</p>}
    {busy && <p role="status">در حال بررسی تصویر…</p>}{imageCount >= DEMO_IMAGE_MAX_COUNT && <p role="status">سقف سه تصویر برای این نمونه تکمیل است.</p>}{notice && <p role="status" className="text-xs leading-6 text-slate-700">{notice}</p>}
    {selectedImage && <div role="group" aria-label="تراز تصویر در جریان متن" className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2"><span className="w-full text-xs leading-5 text-slate-600">تراز فیزیکی تصویر در بند مستقل؛ برای تصویر شناور غیرفعال است و پس از بازگشت به متن حفظ می‌شود. محل در Word ممکن است متفاوت باشد.</span>{([['right', 'راست'], ['center', 'وسط'], ['left', 'چپ']] as [DemoImageAlignment, string][]).map(([value, label]) => <button key={value} type="button" className={control} aria-label={`تراز تصویر ${label}`} aria-pressed={demoImageAlignment(selectedImage.node.attrs.demoImageAlign) === value} disabled={selectedImage.node.attrs.demoFloatPosition != null} onMouseDown={event => event.preventDefault()} onClick={() => { if (setDemoImageAlignment(editor.view, selectedImage, value)) { editor.view.focus(); setNotice('تراز تصویر به‌روزرسانی شد؛ با بازگردانی قابل لغو است.'); } }}>{label}</button>)}</div>}
    {selectedImage && <LetterImageWidth editor={editor} selected={selectedImage} onNotice={setNotice} />}
    {selectedImage && <LetterImageHeight editor={editor} selected={selectedImage} onNotice={setNotice} />}
    {selectedImage && <LetterImageCrop editor={editor} selected={selectedImage} onNotice={setNotice} />}
    {selectedImage && <LetterImageDescription editor={editor} selected={selectedImage} onNotice={setNotice} />}
    {editor.isActive('image') && <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2"><label className="font-bold">عرض تصویر انتخاب‌شده<select aria-label="عرض تصویر انتخاب‌شده" disabled={isDemoFloatingPosition(editor.getAttributes('image').demoFloatPosition)} title="برای تصویر شناور از دستگیره گوشه پایین راست استفاده کنید" className="mr-2 min-h-[44px] rounded border bg-white p-2 disabled:opacity-40" value={[160, 320, 480].includes(Number(editor.getAttributes('image').width)) ? Number(editor.getAttributes('image').width) : "custom"} onChange={event => editor.chain().focus().updateAttributes('image', { width: Number(event.currentTarget.value), height: null }).run()}><option value="custom" disabled>اندازه دلخواه</option><option value={160}>کوچک</option><option value={320}>متوسط</option><option value={480}>بزرگ</option></select></label><button type="button" className={control} onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().deleteSelection().run()}>حذف تصویر انتخاب‌شده</button></div>}
  </div></details>;
}
