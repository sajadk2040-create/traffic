import React, { useState } from 'react';
import type { Editor } from '@tiptap/core';
import { demoDocumentOutline, goToDemoOutlineEntry } from './letterDocumentOutline';

export function LetterDocumentOutline({ editor }: { editor: Editor }) {
  const [message, setMessage] = useState('');
  const { entries, truncated } = demoDocumentOutline(editor.state.doc);
  return <details className="mt-3 rounded-lg border border-slate-200 bg-white p-1">
    <summary className="flex min-h-[44px] cursor-pointer items-center px-2 text-sm font-bold text-slate-700">نمای کلی عنوان‌ها</summary>
    <nav aria-label="نمای کلی عنوان‌های نامه" className="max-w-lg border-t p-2 text-sm">
      <p className="mb-2 text-xs leading-5 text-slate-600">عنوان‌های سطح ۱ تا ۳ بر اساس ترتیب متن، حتی در جدول، نمایش داده می‌شوند. برای ساخت عنوان، سبک بند را در «قالب‌بندی» تغییر دهید. این فقط پیمایش ویرایشگر است و فهرست صفحه‌دار در متن یا Word درج نمی‌کند.</p>
      {entries.length === 0 ? <p>هنوز عنوانی در متن وجود ندارد.</p> : <ol className="max-h-64 space-y-1 overflow-auto">{entries.map((entry, index) => <li key={entry.pos} style={{ paddingInlineStart: `${(entry.level - 1) * 16}px` }}>
        <button type="button" className="min-h-[44px] w-full rounded border border-slate-200 px-2 text-start hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" aria-label={`رفتن به عنوان ${new Intl.NumberFormat('fa-IR').format(index + 1)}، سطح ${new Intl.NumberFormat('fa-IR').format(entry.level)}: ${entry.label}`} onClick={() => { setMessage(goToDemoOutlineEntry(editor, entry) ? '' : 'عنوان تغییر کرده است؛ دوباره انتخاب کنید.'); }}><span className="me-2 text-xs text-slate-500">{new Intl.NumberFormat('fa-IR').format(entry.level)}</span><span className="break-words">{entry.label}</span></button>
      </li>)}</ol>}
      {truncated && <p className="mt-2 text-xs text-amber-800">فقط ۵۰۰ عنوان نخست نمایش داده شده‌اند.</p>}
      <p role="status" className="text-amber-800">{message}</p>
    </nav>
  </details>;
}
