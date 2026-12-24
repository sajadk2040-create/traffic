import React, { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { parseDemoImageWidth, sameDemoImageTarget, setDemoImageWidth, type DemoImageTarget } from './letterImageReplace';

/** Draft width is tied to the exact selected image, never transferred to another. */
export function LetterImageWidth({ editor, selected, onNotice }: { editor: Editor; selected: DemoImageTarget; onNotice: (notice: string) => void }) {
  const [target, setTarget] = useState(selected);
  const [value, setValue] = useState(String(selected.node.attrs.width ?? 320));
  useEffect(() => { setTarget(selected); setValue(String(selected.node.attrs.width ?? 320)); }, [selected.pos, selected.node]);
  const width = parseDemoImageWidth(value), floating = target.node.attrs.demoFloatPosition != null;
  const canSave = !floating && width !== null && (width !== target.node.attrs.width || target.node.attrs.height != null) && sameDemoImageTarget(editor.view, target);
  return <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
    <label className="block text-sm font-bold">عرض دقیق تصویر در جریان متن (پیکسل)<input aria-label="عرض دقیق تصویر در جریان متن" inputMode="numeric" value={value} maxLength={12} disabled={floating} onChange={event => setValue(event.currentTarget.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal disabled:opacity-40" /></label>
    <p className="text-xs leading-5 text-slate-600">عدد صحیح ۴۰ تا ۴۸۰ با رقم فارسی، عربی یا لاتین؛ نسبت تصویر حفظ می‌شود. اندازهٔ نمایش ممکن است به عرض برگه یا خانهٔ جدول محدود شود؛ در Word نیز ممکن است متفاوت باشد. برای تصویر شناور از دستگیره استفاده کنید.</p>
    {!floating && value && width === null && <p className="text-xs text-amber-800">عرض باید عدد صحیح بین ۴۰ و ۴۸۰ باشد.</p>}
    <button type="button" disabled={!canSave} onMouseDown={event => event.preventDefault()} onClick={() => { if (!setDemoImageWidth(editor.view, target, value)) { onNotice('تصویر یا عرض تغییر کرده است؛ دوباره بررسی کنید.'); return; } editor.view.focus(); onNotice('عرض تصویر به‌روزرسانی شد؛ با بازگردانی قابل لغو است.'); }} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 disabled:opacity-40">ثبت عرض دقیق تصویر</button>
  </div>;
}
