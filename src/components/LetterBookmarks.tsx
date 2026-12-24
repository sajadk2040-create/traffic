import React, { useState } from 'react';
import type { Editor } from '@tiptap/core';
import { brokenDemoBookmarkLinkCount, canLinkDemoBookmarkSelection, findDemoBookmarkById, goToDemoBookmarkLink, linkDemoBookmarkSelection, removeDemoBookmarkLink, selectedDemoBookmarkLink } from './letterBookmarkLink';
import { canInsertDemoBookmark, demoBookmarks, demoWordBookmarkNames, goToDemoBookmark, insertDemoBookmark, removeDemoBookmark, validDemoBookmarkName } from './letterBookmark';

export function LetterBookmarks({ editor }: { editor: Editor }) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const bookmarks = demoBookmarks(editor.state.doc);
  const wordNames = demoWordBookmarkNames(editor.state.doc);
  const trimmed = name.trim();
  const duplicate = bookmarks.some(entry => entry.name === trimmed);
  const doc = editor.state.doc, canLink = canLinkDemoBookmarkSelection(editor.state);
  const activeLink = selectedDemoBookmarkLink(editor.state), broken = brokenDemoBookmarkLinkCount(doc);
  return <details className="rounded-lg border border-slate-200 bg-white p-1">
    <summary className="flex min-h-[44px] cursor-pointer items-center px-2 text-sm font-bold text-slate-700">نشانه‌های متن</summary>
    <div className="flex w-72 max-w-full flex-col gap-2 border-t p-2 text-sm" role="group" aria-label="نشانه‌های متن">
      <p className="text-xs leading-5 text-slate-600">مکان‌نما را بدون انتخاب متن قرار دهید، سپس نامی یکتا وارد کنید. نام لاتین پیشنهادی Word کنار هر نشانه است و با تغییر ترتیب ممکن است عوض شود. برخی ساختارهای پیچیده قابل تبدیل نیستند؛ هشدار خروجی Word را بررسی کنید.</p>
      <p className="text-xs leading-5 text-slate-600">برای پیوند داخلی، بخشی از یک بند را انتخاب کنید و «پیوند» کنار نشانه را بزنید. با Ctrl و کلیک، یا با قرار دادن مکان‌نما در پیوند و زدن «رفتن به مقصد پیوند»، به آن بروید. در پیش‌نمایش پیوند معتبر با کلیک یا Enter باز می‌شود؛ پیوندهای معتبر با مقصد منتقل‌شده در Word نیز درج می‌شوند؛ محدودیت‌ها را هنگام خروجی بررسی کنید. حذف نشانه پیوند را نامعتبر می‌کند؛ برش و چسباندن ممکن است پیوند یا شناسهٔ نشانه را حفظ نکند.</p>
      <div className="flex flex-wrap gap-1"><button type="button" className="min-h-[44px] rounded border px-2 disabled:opacity-40" disabled={!activeLink || !findDemoBookmarkById(doc, activeLink)} onMouseDown={event => event.preventDefault()} onClick={() => { if (!goToDemoBookmarkLink(editor.view, activeLink)) setMessage('مقصد پیوند پیدا نشد یا مبهم است.'); }}>رفتن به مقصد پیوند</button><button type="button" className="min-h-[44px] rounded border px-2 disabled:opacity-40" disabled={!editor.isEditable || editor.state.selection.empty || !activeLink} onMouseDown={event => event.preventDefault()} onClick={() => { if (removeDemoBookmarkLink(editor.view)) { editor.view.focus(); setMessage('پیوند از متن انتخاب‌شده برداشته شد.'); } }}>حذف پیوند متن انتخاب‌شده</button></div>
      {broken > 0 && <p role="status" className="text-xs text-amber-800">یک یا چند مقصد پیوند پیدا نشد یا تکراری است؛ پیوندها خودکار به نشانهٔ دیگری وصل نمی‌شوند.</p>}
      <label className="flex flex-col gap-1">نام نشانه<input className="min-h-[44px] rounded border px-2" value={name} maxLength={40} onChange={event => { setName(event.currentTarget.value); setMessage(''); }} /></label>
      <button type="button" className="min-h-[44px] rounded border bg-white px-2 disabled:opacity-40" disabled={!editor.isEditable || !validDemoBookmarkName(trimmed) || duplicate || !canInsertDemoBookmark(editor.state)} onClick={() => { if (insertDemoBookmark(editor, name)) { setName(''); setMessage('نشانه درج شد.'); } else setMessage('درج نشانه ممکن نیست؛ مکان‌نما و نام را بررسی کنید.'); }}>افزودن نشانه در مکان‌نما</button>
      {duplicate && <p className="text-amber-800">این نام قبلاً استفاده شده است.</p>}
      <p role="status">{message}</p>
      {bookmarks.length === 0 ? <p>نشانه‌ای وجود ندارد.</p> : <ul className="max-h-48 space-y-1 overflow-auto">{bookmarks.map(entry => <li key={entry.pos} className="flex flex-wrap items-center gap-1"><span className="min-w-0 flex-1 break-all">{entry.name}<span className="block text-xs text-slate-500" dir={wordNames.has(entry.pos) ? 'ltr' : 'rtl'}>{wordNames.get(entry.pos) ?? 'نامعتبر'}</span></span><button type="button" className="min-h-[44px] rounded border px-2 disabled:opacity-40" aria-label={`پیوند متن انتخابی به نشانه ${entry.name}`} disabled={!editor.isEditable || !canLink} onMouseDown={event => event.preventDefault()} onClick={() => { const node = doc.nodeAt(entry.pos); if (node && linkDemoBookmarkSelection(editor.view, doc, entry.pos, node)) { editor.view.focus(); setMessage('پیوند به نشانه ایجاد شد.'); } else setMessage('پیوند ایجاد نشد؛ انتخاب متن و نشانه را بررسی کنید.'); }}>پیوند</button><button type="button" className="min-h-[44px] rounded border px-2" aria-label={`رفتن به نشانه ${entry.name}`} onClick={() => { if (!goToDemoBookmark(editor, entry.pos, entry.name)) setMessage('نشانه تغییر کرده است؛ دوباره انتخاب کنید.'); }}>رفتن</button><button type="button" disabled={!editor.isEditable} className="min-h-[44px] rounded border px-2 disabled:opacity-40" aria-label={`حذف نشانه ${entry.name}`} onClick={() => { setMessage(removeDemoBookmark(editor, entry.pos, entry.name) ? 'نشانه حذف شد.' : 'نشانه تغییر کرده است؛ دوباره انتخاب کنید.'); }}>حذف</button></li>)}</ul>}
    </div>
  </details>;
}
