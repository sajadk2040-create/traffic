import React from 'react';
import type { Editor } from '@tiptap/react';
import { applyDemoEdgePreset, canApplyDemoEdgePreset, type DemoEdgePreset } from './letterTableBorders';

const options: { value: DemoEdgePreset; label: string; short: string }[] = [
  { value: 'all', label: 'تمام خطوط محدوده انتخاب‌شده', short: 'همه' },
  { value: 'outer', label: 'خطوط بیرونی محدوده انتخاب‌شده', short: 'بیرونی' },
  { value: 'inner', label: 'خطوط داخلی محدوده انتخاب‌شده', short: 'داخلی' },
  { value: 'top', label: 'فقط ضلع بالای محدوده انتخاب‌شده', short: 'فقط بالا' },
  { value: 'right', label: 'فقط ضلع راست محدوده انتخاب‌شده', short: 'فقط راست' },
  { value: 'bottom', label: 'فقط ضلع پایین محدوده انتخاب‌شده', short: 'فقط پایین' },
  { value: 'left', label: 'فقط ضلع چپ محدوده انتخاب‌شده', short: 'فقط چپ' },
  { value: 'none', label: 'حذف خطوط محدوده انتخاب‌شده', short: 'بدون خط' },
  { value: 'default', label: 'بازگردانی نمایش پیش‌فرض اضلاع انتخاب‌شده', short: 'پیش‌فرض' },
];
export function LetterTableBorderPresets({ editor }: { editor: Editor }) {
  const enabled = canApplyDemoEdgePreset(editor.state);
  return <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-2" role="group" aria-label="خطوط محدوده جدول">
    <span className="px-1 text-xs font-bold text-slate-700">خطوط محدوده</span>
    {options.map(option => <button key={option.value} type="button" aria-label={option.label} disabled={!enabled} onMouseDown={event => event.preventDefault()} onClick={() => { applyDemoEdgePreset(editor.view, option.value); editor.view.focus(); }} className="min-h-[44px] rounded border border-slate-200 px-2 text-xs font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 disabled:opacity-40">{option.short}</button>)}
    <span className="basis-full text-xs leading-5 text-slate-600">فقط برای جدول راست‌به‌چپ بدون خانه ادغامی است. گزینه‌های «فقط» سایر اضلاع محدوده را پنهان می‌کنند. پیش‌فرض، فقط نمایش اضلاع را بازنشانی می‌کند و رنگ و ضخامت را حفظ می‌کند. خط مشترک خانه‌های بیرون محدوده ممکن است همچنان دیده شود؛ Word ممکن است مرزهای مشترک را متفاوت نمایش دهد.</span>
  </div>;
}
