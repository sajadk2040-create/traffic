import React from 'react';
import type { Editor } from '@tiptap/react';
import { DEMO_LINE_HEIGHTS, DEMO_PARAGRAPH_SPACING, getDemoBlockStyle, setDemoBlockAttribute, setDemoBlockStyle, type DemoBlockAttribute } from './letterEditorSchema';

const button = 'min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 disabled:opacity-40';
const select = 'min-h-[40px] rounded border border-slate-200 bg-white px-2 text-sm disabled:opacity-40';
function FormatButton({ label, active, run }: { label: string; active?: boolean; run: () => void }) {
  return <button type="button" className={`${button} ${active ? '!bg-sky-100 !text-sky-900' : ''}`} aria-pressed={active} onMouseDown={event => event.preventDefault()} onClick={run}>{label}</button>;
}
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <details className="min-w-0 rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-2 px-3 text-sm font-bold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700">{title}<span aria-hidden="true">▾</span></summary><div role="group" aria-label={`قالب‌بندی ${title}`} className="flex max-w-xl flex-wrap items-center gap-2 border-t p-2">{children}</div></details>;
}
export function LetterFormatPanel({ editor }: { editor: Editor }) {
  const attrs = editor.isActive('heading') ? editor.getAttributes('heading') : editor.getAttributes('paragraph');
  const setBlock = (key: DemoBlockAttribute, value: string | null) => { editor.chain().focus().command(({ tr }) => setDemoBlockAttribute(tr, key, value)).run(); };
  return <div className="flex flex-wrap items-start gap-2" role="group" aria-label="گروه‌های قالب‌بندی">
    <Group title="متن">
      <label className="flex items-center gap-1 text-xs font-bold">قلم<select aria-label="قلم در قالب‌بندی متن" className={select} value={['B Mitra', 'Vazirmatn', 'Tahoma', 'Arial', 'Georgia'].includes(editor.getAttributes('textStyle').fontFamily) ? editor.getAttributes('textStyle').fontFamily : ''} onChange={event => { const value = event.currentTarget.value; if (value) editor.chain().focus().setFontFamily(value).run(); else editor.chain().focus().unsetFontFamily().run(); }}><option value="">پیش‌فرض</option><option value="B Mitra">B Mitra (در صورت نصب)</option><option value="Vazirmatn">وزیرمتن</option><option value="Tahoma">تاهوما (در صورت نصب)</option><option value="Arial">آریال (در صورت نصب)</option><option value="Georgia">جورجیا (در صورت نصب)</option></select></label>
      <label className="flex items-center gap-1 text-xs font-bold">اندازه<select aria-label="اندازه در قالب‌بندی متن" className={select} value={editor.getAttributes('textStyle').fontSize ?? ''} onChange={event => { const value = event.currentTarget.value; if (value) editor.chain().focus().setFontSize(value).run(); else editor.chain().focus().unsetFontSize().run(); }}><option value="">پیش‌فرض</option>{(() => { const value = editor.getAttributes('textStyle').fontSize; return typeof value === 'string' && /^(?:[6-9]|[1-6]\d|7[0-2])(?:\.5)?pt$/.test(value) && !['12pt', '13.5pt', '14pt'].includes(value) ? <option value={value}>{value} (واردشده)</option> : null; })()}{[12, 13.5, 14].map(n => <option key={`${n}pt`} value={`${n}pt`}>{new Intl.NumberFormat('fa-IR').format(n)} پوینت</option>)}{[12, 14, 16, 18, 20, 24, 28].map(n => <option key={`${n}px`} value={`${n}px`}>{new Intl.NumberFormat('fa-IR').format(n)} پیکسل</option>)}</select></label>
      <FormatButton label="درشت" active={editor.isActive('bold')} run={() => { editor.chain().focus().toggleBold().run(); }} />
      <FormatButton label="مورب" active={editor.isActive('italic')} run={() => { editor.chain().focus().toggleItalic().run(); }} />
      <FormatButton label="زیرخط" active={editor.isActive('underline')} run={() => { editor.chain().focus().toggleUnderline().run(); }} />
      <FormatButton label="خط‌خورده" active={editor.isActive('strike')} run={() => { editor.chain().focus().toggleStrike().run(); }} />
      <FormatButton label="بالانویس" active={editor.isActive('superscript')} run={() => { editor.chain().focus().toggleSuperscript().run(); }} />
      <FormatButton label="پایین‌نویس" active={editor.isActive('subscript')} run={() => { editor.chain().focus().toggleSubscript().run(); }} />
      <label className="flex items-center gap-1 text-xs font-bold">رنگ<select aria-label="رنگ در قالب‌بندی متن" className={select} value={editor.getAttributes('textStyle').color ?? ''} onChange={event => { const value = event.currentTarget.value; if (value) editor.chain().focus().setColor(value).run(); else editor.chain().focus().unsetColor().run(); }}><option value="">پیش‌فرض</option><option value="#0f172a">تیره</option><option value="#0369a1">آبی</option><option value="#0f766e">سبزآبی</option><option value="#b91c1c">قرمز</option></select></label>
      <FormatButton label="پاک‌کردن قالب نویسه" run={() => { editor.chain().focus().unsetAllMarks().run(); }} />
      <span className="text-xs leading-5 text-slate-600">پاک‌کردن قالب نویسه همهٔ نشان‌گذاری‌های متن انتخاب‌شده، از جمله پیوند را برمی‌دارد؛ تنظیمات بند را تغییر نمی‌دهد.</span>
    </Group>
    <Group title="بند و فاصله">
      <label className="flex items-center gap-1 text-xs font-bold">سبک بند<select aria-label="سبک بند در قالب‌بندی" className={select} value={getDemoBlockStyle(editor.state.tr)} onChange={event => { const level = Number(event.currentTarget.value) as 0 | 1 | 2 | 3; editor.chain().focus().command(({ tr }) => setDemoBlockStyle(tr, level)).run(); }}><option value="mixed" disabled>سبک‌های متفاوت</option><option value="other" disabled>عنوان دیگر</option><option value="0">متن عادی</option><option value="1">عنوان ۱</option><option value="2">عنوان ۲</option><option value="3">عنوان ۳</option></select></label>
      {([['right', 'راست‌چین'], ['center', 'وسط‌چین'], ['left', 'چپ‌چین'], ['justify', 'دوطرفه']] as const).map(([value, label]) => <FormatButton key={value} label={label} active={editor.isActive({ textAlign: value })} run={() => { editor.chain().focus().setTextAlign(value).run(); }} />)}
      <label className="flex items-center gap-1 text-xs font-bold">فاصله خطوط<select aria-label="فاصله خطوط در قالب‌بندی بند" className={select} value={attrs.demoLineHeight ?? ''} onChange={event => setBlock('demoLineHeight', event.currentTarget.value || null)}><option value="">پیش‌فرض</option>{DEMO_LINE_HEIGHTS.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      {([['demoSpaceBefore', 'فاصله پیش از بند'], ['demoSpaceAfter', 'فاصله پس از بند']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-1 text-xs font-bold">{label}<select aria-label={`${label} در قالب‌بندی`} className={select} value={attrs[key] ?? ''} onChange={event => setBlock(key, event.currentTarget.value || null)}><option value="">پیش‌فرض</option>{DEMO_PARAGRAPH_SPACING.map(value => <option key={value} value={value}>{new Intl.NumberFormat('fa-IR').format(Number.parseInt(value, 10))} پیکسل</option>)}</select></label>)}
      <span className="text-xs leading-5 text-slate-600">عنوان برای بند نخست هر مورد فهرست اعمال نمی‌شود. فاصله‌ها در Word تقریبی‌اند.</span>
    </Group>
    <Group title="فهرست‌ها">
      <FormatButton label="فهرست نشانه‌دار" active={editor.isActive('bulletList')} run={() => { editor.chain().focus().toggleBulletList().run(); }} />
      <FormatButton label="فهرست شماره‌دار" active={editor.isActive('orderedList')} run={() => { editor.chain().focus().toggleOrderedList().run(); }} />
    </Group>
  </div>;
}
