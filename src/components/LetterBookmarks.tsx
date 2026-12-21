import React, { useState } from 'react';
import type { Editor } from '@tiptap/core';
import { canInsertDemoBookmark, demoBookmarks, demoWordBookmarkNames, goToDemoBookmark, insertDemoBookmark, removeDemoBookmark, validDemoBookmarkName } from './letterBookmark';

export function LetterBookmarks({ editor }: { editor: Editor }) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const bookmarks = demoBookmarks(editor.state.doc);
  const wordNames = demoWordBookmarkNames(editor.state.doc);
  const trimmed = name.trim();
  const duplicate = bookmarks.some(entry => entry.name === trimmed);
  return <details className="rounded-lg border border-slate-200 bg-white p-1">
    <summary className="flex min-h-[44px] cursor-pointer items-center px-2 text-sm font-bold text-slate-700">نشانه‌های متن</summary>
    <div className="flex w-72 max-w-full flex-col gap-2 border-t p-2 text-sm" role="group" aria-label="نشانه‌های متن">
      <p className="text-xs leading-5 text-slate-600">مکان‌نما را بدون انتخاب متن قرار دهید، سپس نامی یکتا وارد کنید. نشانه‌های بندهای بدنهٔ اصلی با نام لاتین تولیدشده به Word منتقل می‌شوند؛ نشانه‌های جدول و فهرست منتقل نمی‌شوند. نام Word با تغییر ترتیب ممکن است عوض شود.</p>
      <label className="flex flex-col gap-1">نام نشانه<input className="min-h-[44px] rounded border px-2" value={name} maxLength={40} onChange={event => { setName(event.currentTarget.value); setMessage(''); }} /></label>
      <button type="button" className="min-h-[44px] rounded border bg-white px-2 disabled:opacity-40" disabled={!editor.isEditable || !validDemoBookmarkName(trimmed) || duplicate || !canInsertDemoBookmark(editor.state)} onClick={() => { if (insertDemoBookmark(editor, name)) { setName(''); setMessage('نشانه درج شد.'); } else setMessage('درج نشانه ممکن نیست؛ مکان‌نما و نام را بررسی کنید.'); }}>افزودن نشانه در مکان‌نما</button>
      {duplicate && <p className="text-amber-800">این نام قبلاً استفاده شده است.</p>}
      <p role="status">{message}</p>
      {bookmarks.length === 0 ? <p>نشانه‌ای وجود ندارد.</p> : <ul className="max-h-48 space-y-1 overflow-auto">{bookmarks.map(entry => <li key={entry.pos} className="flex flex-wrap items-center gap-1"><span className="min-w-0 flex-1 break-all">{entry.name}<span className="block text-xs text-slate-500" dir={wordNames.has(entry.pos) ? 'ltr' : 'rtl'}>{wordNames.get(entry.pos) ?? 'در Word منتقل نمی‌شود'}</span></span><button type="button" className="min-h-[44px] rounded border px-2" aria-label={`رفتن به نشانه ${entry.name}`} onClick={() => { if (!goToDemoBookmark(editor, entry.pos, entry.name)) setMessage('نشانه تغییر کرده است؛ دوباره انتخاب کنید.'); }}>رفتن</button><button type="button" disabled={!editor.isEditable} className="min-h-[44px] rounded border px-2 disabled:opacity-40" aria-label={`حذف نشانه ${entry.name}`} onClick={() => { setMessage(removeDemoBookmark(editor, entry.pos, entry.name) ? 'نشانه حذف شد.' : 'نشانه تغییر کرده است؛ دوباره انتخاب کنید.'); }}>حذف</button></li>)}</ul>}
    </div>
  </details>;
}
