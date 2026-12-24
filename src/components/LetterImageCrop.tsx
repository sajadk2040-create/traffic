import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';
import { applyDemoImagePixelEdit, cropPixelRect, EMPTY_CROP, restoreDemoImagePixelEdit, type CropInsets } from './letterImageCrop';
import { sameDemoImageTarget, type DemoImageTarget } from './letterImageReplace';

const button = 'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';
type Point = { x: number; y: number };
const asDataUrl = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader(); reader.onerror = () => reject(new Error('read'));
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read')); reader.readAsDataURL(blob);
});

export function LetterImageCrop({ editor, selected, onNotice }: { editor: Editor; selected: DemoImageTarget; onNotice: (notice: string) => void }) {
  const [target, setTarget] = useState(selected), [crop, setCrop] = useState<CropInsets>(EMPTY_CROP);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const image = useRef<HTMLImageElement>(null), preview = useRef<HTMLDivElement>(null), drag = useRef<Point | null>(null), active = useRef(true), revision = useRef(0);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { revision.current++; setTarget(selected); setCrop(EMPTY_CROP); setReady(!!image.current?.complete && !!image.current.naturalWidth); setMessage(''); drag.current = null; }, [selected.node, selected.pos]);
  const src = selected.node.attrs.src, floating = selected.node.attrs.demoFloatPosition != null;
  const sameTarget = target.pos === selected.pos && target.node === selected.node && sameDemoImageTarget(editor.view, target);
  const hasCrop = Object.values(crop).some(value => value !== 0);
  const validSrc = demoImageDataUrlAllowed(src);
  const canCrop = sameTarget && !floating && !busy && ready && validSrc && hasCrop;
  const canRestore = sameTarget && !floating && !busy && demoImageDataUrlAllowed(selected.node.attrs.demoCropOriginalSrc);
  const point = (event: React.PointerEvent<HTMLDivElement>): Point | null => {
    const rect = preview.current?.getBoundingClientRect(); if (!rect?.width || !rect.height) return null;
    return { x: Math.max(0, Math.min(100, Math.round((event.clientX - rect.left) / rect.width * 100))), y: Math.max(0, Math.min(100, Math.round((event.clientY - rect.top) / rect.height * 100))) };
  };
  const finishDrag = (start: Point, end: Point) => {
    const left = Math.min(start.x, end.x), right = 100 - Math.max(start.x, end.x), top = Math.min(start.y, end.y), bottom = 100 - Math.max(start.y, end.y);
    if (left + right <= 95 && top + bottom <= 95) { setCrop({ left, right, top, bottom }); setMessage(''); }
    else setMessage('محدوده باید دست‌کم پنج درصد عرض و ارتفاع تصویر باشد.');
  };
  const update = (key: keyof CropInsets, value: number) => {
    setCrop(previous => {
      const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
      return { ...previous, [key]: Math.min(value, 95 - previous[opposite[key]]) };
    }); setMessage('');
  };
  const transform = async (operation: 'crop' | 'right' | 'left') => {
    const originalTarget = target, generation = revision.current, img = image.current;
    if (!sameTarget || floating || busy || !ready || !validSrc || !img || !sameDemoImageTarget(editor.view, originalTarget) || (operation === 'crop' && !hasCrop)) return;
    const rect = cropPixelRect(operation === 'crop' ? crop : EMPTY_CROP, img.naturalWidth, img.naturalHeight);
    if (!rect) { setMessage('ابعاد تصویر یا محدوده انتخاب‌شده معتبر نیست.'); return; }
    if (operation === 'crop' && rect.x === 0 && rect.y === 0 && rect.width === img.naturalWidth && rect.height === img.naturalHeight) { setMessage('این محدوده در ابعاد پیکسلی تصویر تغییری ایجاد نمی‌کند.'); return; }
    setBusy(true); setMessage('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = operation === 'crop' ? rect.width : rect.height;
      canvas.height = operation === 'crop' ? rect.height : rect.width;
      const context = canvas.getContext('2d'); if (!context) throw new Error('canvas');
      if (operation === 'crop') context.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
      else {
        if (operation === 'right') { context.translate(canvas.width, 0); context.rotate(Math.PI / 2); }
        else { context.translate(0, canvas.height); context.rotate(-Math.PI / 2); }
        context.drawImage(img, 0, 0);
      }
      const mime = src.startsWith('data:image/jpeg;') ? 'image/jpeg' : 'image/png';
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.92));
      if (!blob || blob.type !== mime || blob.size > 2 * 1024 * 1024) { if (active.current) setMessage('تصویر ویرایش‌شده قابل تولید نیست یا از سقف ۲ مگابایت بیشتر است.'); return; }
      const result = await asDataUrl(blob);
      if (!active.current || editor.isDestroyed) return;
      if (generation !== revision.current) { setMessage('انتخاب تصویر تغییر کرده است؛ دوباره تصویر را انتخاب کنید.'); return; }
      if (!applyDemoImagePixelEdit(editor.view, originalTarget, result)) { setMessage('تصویر انتخاب‌شده تغییر کرده است یا نتیجه تفاوتی ندارد.'); return; }
      editor.view.focus(); onNotice(operation === 'crop' ? 'برش تصویر ثبت شد؛ تصویر اولیه از همین پنل یا با بازگردانی قابل بازیابی است.' : 'چرخش تصویر ثبت شد؛ تصویر اولیه از همین پنل یا با بازگردانی قابل بازیابی است.');
    } catch { if (active.current) setMessage('ویرایش تصویر ممکن نشد؛ تصویر دیگری انتخاب کنید.'); }
    finally { if (active.current) setBusy(false); }
  };
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
  const controls: [keyof CropInsets, string][] = [['left', 'چپ'], ['right', 'راست'], ['top', 'بالا'], ['bottom', 'پایین']];
  return <details className="rounded-lg border border-slate-200 bg-slate-50 p-2"><summary className="min-h-[44px] cursor-pointer text-sm font-bold">برش و چرخش تصویر انتخاب‌شده</summary>
    <div className="space-y-2 border-t border-slate-200 pt-2">
      <p className="text-xs leading-5 text-slate-600">در پیش‌نمایش از یک گوشه تا گوشهٔ مقابل بکشید، یا با لغزنده‌های صفحه‌کلید و لمس درصد حذف از هر لبه را تنظیم کنید. برش فقط پس از ثبت اعمال می‌شود. چرخش ۹۰ درجه نیز پس از زدن دکمه اعمال می‌شود و محدودهٔ برشِ ثبت‌نشده را پاک می‌کند. در تصویر شناور ابتدا به جریان متن برگردید.</p>
      <p className="text-xs leading-5 text-slate-600">عرض فعلی هنگام برش، چرخش و بازیابی حفظ می‌شود، ولی نسبت و ارتفاع تغییر می‌کند. تصویر اصلی برای بازیابی در پیش‌نویس محلی نگه داشته می‌شود و ممکن است حجم حافظه را افزایش دهد؛ در فایل Word فقط تصویر ویرایش‌شده قرار می‌گیرد. خروجی PNG یا JPEG جدید است: JPEG دوباره فشرده و فراداده حذف می‌شود؛ WebP به PNG تبدیل می‌شود و اگر نتیجه بیش از ۲ مگابایت باشد ویرایش ثبت نمی‌شود. محتوای متحرک به یک قاب تبدیل می‌شود.</p>
      {validSrc && <div ref={preview} dir="ltr" aria-label="پیش‌نمایش محدوده برش" className="relative inline-block max-w-full select-none overflow-hidden bg-slate-200 align-top" style={{ touchAction: 'none', cursor: floating ? 'default' : 'crosshair' }} onPointerDown={event => { if (!sameTarget || floating || busy || !ready || event.button !== 0) return; const p = point(event); if (!p) return; event.preventDefault(); drag.current = p; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => { if (!drag.current) return; const p = point(event); if (p && Math.abs(p.x - drag.current.x) >= 5 && Math.abs(p.y - drag.current.y) >= 5) finishDrag(drag.current, p); }} onPointerUp={event => { if (!drag.current) return; const p = point(event); if (p) finishDrag(drag.current, p); drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <img ref={image} src={src} alt="" draggable={false} onLoad={() => setReady(true)} onError={() => setReady(false)} className="block max-h-64 max-w-full object-contain" />
        <div aria-hidden="true" className="pointer-events-none absolute border-2 border-white" style={{ left: `${crop.left}%`, right: `${crop.right}%`, top: `${crop.top}%`, bottom: `${crop.bottom}%`, boxShadow: '0 0 0 9999px rgba(15,23,42,.5)' }} />
      </div>}
      <div role="group" aria-label="تنظیم لبه‌های برش" className="grid gap-2 sm:grid-cols-2">{controls.map(([key, label]) => <label key={key} className="text-xs font-bold">حذف از {label}: {crop[key]}٪<input aria-label={`حذف از ${label}`} className="block min-h-[44px] w-full" dir="ltr" type="range" min={0} max={95 - crop[opposite[key]]} step={1} value={crop[key]} disabled={!sameTarget || floating || busy || !ready} onChange={event => update(key, Number(event.currentTarget.value))} /></label>)}</div>
      {message && <p role="status" className="text-xs text-amber-800">{message}</p>}
      {busy && <p role="status" className="text-xs">در حال آماده‌سازی تصویر ویرایش‌شده…</p>}
      <div className="flex flex-wrap gap-2"><button type="button" disabled={!canCrop} onMouseDown={event => event.preventDefault()} onClick={() => { void transform('crop'); }} className={button}>ثبت برش تصویر</button><button type="button" disabled={!sameTarget || floating || busy || !ready || !validSrc} onMouseDown={event => event.preventDefault()} onClick={() => { void transform('right'); }} className={button}>چرخش تصویر ۹۰ درجه به راست</button><button type="button" disabled={!sameTarget || floating || busy || !ready || !validSrc} onMouseDown={event => event.preventDefault()} onClick={() => { void transform('left'); }} className={button}>چرخش تصویر ۹۰ درجه به چپ</button><button type="button" disabled={!canRestore} onMouseDown={event => event.preventDefault()} onClick={() => { if (!restoreDemoImagePixelEdit(editor.view, target)) { setMessage('تصویر انتخاب‌شده تغییر کرده است.'); return; } editor.view.focus(); onNotice('تصویر پیش از نخستین برش یا چرخش بازیابی شد؛ با بازگردانی قابل لغو است.'); }} className={button}>بازیابی تصویر پیش از برش یا چرخش</button></div>
    </div>
  </details>;
}
