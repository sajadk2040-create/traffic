import React from 'react';
import type { Editor } from '@tiptap/react';
import { getDemoCellAttribute, setDemoCellAttribute } from './letterEditorSchema';

/** All four edges of each selected cell; shared borders may resolve differently. */
export function LetterCellBorderControls({ editor, context = false, afterChange }: { editor: Editor; context?: boolean; afterChange?: () => void }) {
  const controls = [
    { key: 'demoCellBorderColor' as const, title: 'رنگ خط خانه', options: [['slate', 'خاکستری'], ['black', 'تیره'], ['blue', 'آبی'], ['teal', 'سبزآبی'], ['red', 'قرمز']] },
    { key: 'demoCellBorderStyle' as const, title: 'نوع خط خانه', options: [['solid', 'پیوسته'], ['dashed', 'خط‌چین'], ['dotted', 'نقطه‌چین']] },
  ];
  return <>{controls.map(({ key, title, options }) => <label key={key} className={context ? 'flex min-h-[40px] items-center justify-between gap-2 text-sm text-slate-700' : 'flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold'}>{title}<select aria-label={`${title}${context ? ' در تنظیمات جدول' : '‌های انتخاب‌شده'}`} disabled={!editor.isActive('table')} value={getDemoCellAttribute(editor.state, key)} className={context ? 'min-h-[36px] rounded border border-slate-200 bg-white px-2' : 'min-h-[40px] bg-white disabled:opacity-40'} onChange={event => { const value = event.currentTarget.value || null; editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, key, value)).run(); afterChange?.(); }}><option value="mixed" disabled>مقادیر متفاوت</option><option value="">پیش‌فرض</option>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>)}</>;
}
