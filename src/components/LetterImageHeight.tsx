import React, { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';
import { demoImageWidthForHeight, demoImageOriginalFlowWidth, sameDemoImageTarget, setDemoImageWidth, type DemoImageTarget } from './letterImageReplace';

type Dimensions = { src: string; width: number; height: number };

/** The requested height only determines width; the original aspect ratio is never distorted. */
export function LetterImageHeight({ editor, selected, onNotice }: { editor: Editor; selected: DemoImageTarget; onNotice: (notice: string) => void }) {
  const [dimensions, setDimensions] = useState<Dimensions | null>(null);
  const [value, setValue] = useState('');
  const [target, setTarget] = useState(selected);
  const src = selected.node.attrs.src;
  useEffect(() => {
    let active = true;
    setDimensions(null);
    if (!demoImageDataUrlAllowed(src)) return () => { active = false; };
    const image = new Image();
    image.onload = () => { if (active && image.naturalWidth && image.naturalHeight) setDimensions({ src, width: image.naturalWidth, height: image.naturalHeight }); };
    image.onerror = () => { if (active) setDimensions(null); };
    image.src = src;
    return () => { active = false; image.onload = null; image.onerror = null; };
  }, [src]);
  useEffect(() => {
    setTarget(selected);
    if (!dimensions || dimensions.src !== src) { setValue(''); return; }
    const width = typeof selected.node.attrs.width === 'number' ? selected.node.attrs.width : 320;
    setValue(String(Math.round(width * dimensions.height / dimensions.width)));
  }, [selected.pos, selected.node, dimensions, src]);
  const floating = selected.node.attrs.demoFloatPosition != null;
  const width = dimensions && dimensions.src === src ? demoImageWidthForHeight(value, dimensions.width, dimensions.height) : null;
  const effectiveHeight = width !== null && dimensions ? Math.round(width * dimensions.height / dimensions.width) : null;
  const originalWidth = dimensions && dimensions.src === src ? demoImageOriginalFlowWidth(dimensions.width) : null;
  const originalHeight = originalWidth !== null && dimensions ? Math.round(originalWidth * dimensions.height / dimensions.width) : null;
  const sameTarget = target.pos === selected.pos && target.node === selected.node && sameDemoImageTarget(editor.view, target);
  const canRestore = sameTarget && !floating && originalWidth !== null && (originalWidth !== selected.node.attrs.width || selected.node.attrs.height != null);
  const canSave = target.pos === selected.pos && target.node === selected.node && !floating && width !== null && (width !== selected.node.attrs.width || selected.node.attrs.height != null) && sameDemoImageTarget(editor.view, selected);
  return <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
    <label className="block text-sm font-bold">ارتفاع تقریبی تصویر در جریان متن (پیکسل)<input aria-label="ارتفاع تصویر در جریان متن" inputMode="numeric" value={value} maxLength={11} disabled={floating || !dimensions || dimensions.src !== src} onChange={event => setValue(event.currentTarget.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal disabled:opacity-40" /></label>
    <p className="text-xs leading-5 text-slate-600">ارتفاع را به‌صورت عدد صحیح مثبت وارد کنید. نسبت تصویر حفظ می‌شود و عرض متناظر به نزدیک‌ترین پیکسل گرد می‌شود؛ عرض باید بین ۴۰ تا ۴۸۰ پیکسل باشد. اندازهٔ واقعی ممکن است به فضای برگه یا خانه جدول محدود شود و در Word متفاوت باشد. برای تصویر شناور از دستگیره استفاده کنید.</p>
    {!dimensions && <p role="status" className="text-xs text-slate-600">ابعاد تصویر در حال بررسی است یا قابل خواندن نیست.</p>}
    {!floating && dimensions && value && width === null && <p className="text-xs text-amber-800">ارتفاع معتبر وارد کنید؛ عرض متناظر باید بین ۴۰ و ۴۸۰ پیکسل باشد.</p>}
    {!floating && width !== null && <p className="text-xs text-slate-600">عرض محاسبه‌شده: {width} پیکسل؛ ارتفاع تقریبی پس از گرد کردن: {effectiveHeight} پیکسل.</p>}
    {dimensions && dimensions.src === src && originalWidth !== null && <div className="space-y-2 border-t border-slate-200 pt-2">
      <p className="text-xs leading-5 text-slate-600">ابعاد اصلی تشخیص‌داده‌شده در مرورگر: {dimensions.width} × {dimensions.height} پیکسل (عرض × ارتفاع). با بازگردانی، عرض {originalWidth} و ارتفاع تقریبی {originalHeight} پیکسل می‌شود{originalWidth !== dimensions.width ? '؛ عرض اصلی خارج از محدودهٔ ۴۰ تا ۴۸۰ است و محدود شده است' : ''}. نسبت حفظ می‌شود؛ فضای برگه یا خانه جدول و نمایش Word می‌توانند اندازهٔ نمایش را تغییر دهند.</p>
      <button type="button" disabled={!canRestore} onMouseDown={event => event.preventDefault()} onClick={() => { if (originalWidth === null || !setDemoImageWidth(editor.view, target, String(originalWidth))) { onNotice('تصویر انتخاب‌شده تغییر کرده است؛ دوباره بررسی کنید.'); return; } editor.view.focus(); onNotice(originalWidth === dimensions.width ? 'اندازهٔ اصلی تصویر اعمال شد؛ با بازگردانی قابل لغو است.' : 'اندازهٔ تصویر در محدودهٔ مجاز اعمال شد؛ با بازگردانی قابل لغو است.'); }} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 disabled:opacity-40">بازگرداندن اندازه اصلی تصویر در جریان متن</button>
    </div>}
    <button type="button" disabled={!canSave} onMouseDown={event => event.preventDefault()} onClick={() => { if (width === null || !setDemoImageWidth(editor.view, target, String(width))) { onNotice('تصویر یا ارتفاع تغییر کرده است؛ دوباره بررسی کنید.'); return; } editor.view.focus(); onNotice('اندازهٔ تصویر به‌روزرسانی شد؛ با بازگردانی قابل لغو است.'); }} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 disabled:opacity-40">ثبت ارتفاع تصویر</button>
  </div>;
}
