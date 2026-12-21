import React, { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { sameDemoImageTarget, setDemoImageDescription, type DemoImageTarget } from './letterImageReplace';

/** Drafts are scoped to a specific immutable selected image, never silently copied to another. */
export function LetterImageDescription({ editor, selected, onNotice }: { editor: Editor; selected: DemoImageTarget; onNotice: (notice: string) => void }) {
  const [target, setTarget] = useState(selected);
  const [description, setDescription] = useState(typeof selected.node.attrs.alt === 'string' ? selected.node.attrs.alt.slice(0, 120) : '');
  useEffect(() => { setTarget(selected); setDescription(typeof selected.node.attrs.alt === 'string' ? selected.node.attrs.alt.slice(0, 120) : ''); }, [selected.pos, selected.node]);
  const valid = description.trim(), canSave = !!valid && valid !== target.node.attrs.alt && sameDemoImageTarget(editor.view, target);
  return <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
    <label className="block text-sm font-bold">توضیح تصویر انتخاب‌شده برای دسترس‌پذیری<input aria-label="توضیح فعلی تصویر انتخاب‌شده" value={description} maxLength={120} onChange={event => setDescription(event.currentTarget.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-normal" /></label>
    <p className="text-xs leading-5 text-slate-600">توضیحی کوتاه و معنی‌دار بنویسید؛ فقط توضیح تغییر می‌کند، نه فایل یا اندازه و موقعیت تصویر.</p>
    <button type="button" disabled={!canSave} onMouseDown={event => event.preventDefault()} onClick={() => { if (!setDemoImageDescription(editor.view, target, description)) { onNotice('تصویر انتخاب‌شده تغییر کرده است؛ دوباره آن را انتخاب کنید.'); return; } editor.view.focus(); onNotice('توضیح تصویر به‌روزرسانی شد؛ با بازگردانی قابل لغو است.'); }} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 disabled:opacity-40">ثبت توضیح تصویر انتخاب‌شده</button>
  </div>;
}
