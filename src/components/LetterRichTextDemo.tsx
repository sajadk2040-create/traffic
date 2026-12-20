import React, { useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { LetterSearchDemo } from './LetterSearchDemo';
import { LetterImageInsertDemo } from './LetterImageInsertDemo';
import { demoLetterExtensions, demoLetterDocumentFromText, DEMO_SYMBOLS, DEMO_LINE_HEIGHTS, setDemoBlockAttribute } from './letterEditorSchema';
import type { JSONContent } from '@tiptap/core';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Italic, Underline as UnderlineIcon, List, ListOrdered, Redo2, Undo2, Table2, IndentIncrease, IndentDecrease, Languages } from 'lucide-react';

const buttonStyle = 'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 text-sm font-bold hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';

type RichProps = { initialText: string; initialDocument?: JSONContent; onChange: (plain: string, document: JSONContent) => void };
function ToolButton({ label, active, disabled, action, children }: { label: string; active?: boolean; disabled?: boolean; action: () => void; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active === undefined ? undefined : active} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={action} className={`${buttonStyle} ${active ? 'bg-sky-100 text-sky-900' : 'bg-white text-slate-700'}`}>{children}</button>;
}
function RichToolbar({ editor, pasteMode, setPasteMode }: { editor: Editor; pasteMode: 'rich' | 'plain'; setPasteMode: (mode: 'rich' | 'plain') => void }) {
  const blockAttrs = editor.isActive('heading') ? editor.getAttributes('heading') : editor.getAttributes('paragraph');
  const cellAttrs = editor.isActive('tableHeader') ? editor.getAttributes('tableHeader') : editor.getAttributes('tableCell');
  const formatBlock = (key: 'demoLineHeight' | 'demoDirection', value: string | null) => { editor.chain().focus().command(({ tr }) => setDemoBlockAttribute(tr, key, value)).run(); };
  return <div className="flex flex-wrap items-center gap-1 border-b bg-slate-50 p-2" role="group" aria-label="ابزار نگارش پیش‌نویس نمونه">
    <ToolButton label="درشت" active={editor.isActive('bold')} action={() => { editor.chain().focus().toggleBold().run(); }}><Bold size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="مورب" active={editor.isActive('italic')} action={() => { editor.chain().focus().toggleItalic().run(); }}><Italic size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="زیرخط" active={editor.isActive('underline')} action={() => { editor.chain().focus().toggleUnderline().run(); }}><UnderlineIcon size={17} aria-hidden="true" /></ToolButton>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">اندازه<select aria-label="اندازه قلم" className="min-h-[40px] bg-white" value={editor.getAttributes('textStyle').fontSize ?? ''} onChange={event => { const size = event.currentTarget.value; if (size) editor.chain().focus().setFontSize(size).run(); else editor.chain().focus().unsetFontSize().run(); }}><option value="">پیش‌فرض</option>{[12, 14, 16, 18, 20, 24, 28].map(n => <option key={n} value={`${n}px`}>{new Intl.NumberFormat('fa-IR').format(n)}</option>)}</select></label>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">رنگ<select aria-label="رنگ متن" className="min-h-[40px] max-w-24 bg-white" value={editor.getAttributes('textStyle').color ?? ''} onChange={event => { const color = event.currentTarget.value; if (color) editor.chain().focus().setColor(color).run(); else editor.chain().focus().unsetColor().run(); }}><option value="">پیش‌فرض</option><option value="#0f172a">تیره</option><option value="#0369a1">آبی</option><option value="#0f766e">سبزآبی</option><option value="#b91c1c">قرمز</option></select></label>
    <ToolButton label="تراز راست" active={editor.isActive({ textAlign: 'right' })} action={() => { editor.chain().focus().setTextAlign('right').run(); }}><AlignRight size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز وسط" active={editor.isActive({ textAlign: 'center' })} action={() => { editor.chain().focus().setTextAlign('center').run(); }}><AlignCenter size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز چپ" active={editor.isActive({ textAlign: 'left' })} action={() => { editor.chain().focus().setTextAlign('left').run(); }}><AlignLeft size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز دوطرفه" active={editor.isActive({ textAlign: 'justify' })} action={() => { editor.chain().focus().setTextAlign('justify').run(); }}><AlignJustify size={17} aria-hidden="true" /></ToolButton>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">فاصله خطوط<select aria-label="فاصله خطوط بند انتخاب‌شده" className="min-h-[40px] bg-white" value={blockAttrs.demoLineHeight ?? ''} onChange={event => formatBlock('demoLineHeight', event.currentTarget.value || null)}><option value="">پیش‌فرض</option>{DEMO_LINE_HEIGHTS.map(value => <option key={value} value={value}>{value.replace(/[0-9]/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])}</option>)}</select></label>
    <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><Languages size={17} aria-hidden="true" />نویسه و جهت</summary><div className="flex max-w-xl flex-wrap gap-1 border-t pt-2" role="group" aria-label="نویسه‌ها و جهت بند">{DEMO_SYMBOLS.map(symbol => <ToolButton key={symbol.label} label={`درج ${symbol.label}`} action={() => { editor.chain().focus().insertContent({ type: 'text', text: symbol.text }).run(); }}>{symbol.label}</ToolButton>)}<ToolButton label="جهت راست به چپ بند" active={blockAttrs.demoDirection === 'rtl'} action={() => formatBlock('demoDirection', 'rtl')}>راست‌به‌چپ</ToolButton><ToolButton label="جهت چپ به راست بند" active={blockAttrs.demoDirection === 'ltr'} action={() => formatBlock('demoDirection', 'ltr')}>چپ‌به‌راست</ToolButton><ToolButton label="جهت پیش‌فرض بند" action={() => formatBlock('demoDirection', null)}>جهت پیش‌فرض</ToolButton></div></details>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">چسباندن<select aria-label="شیوه چسباندن متن" value={pasteMode} className="min-h-[40px] bg-white" onChange={event => setPasteMode(event.currentTarget.value === 'plain' ? 'plain' : 'rich')}><option value="rich">قالب پشتیبانی‌شده</option><option value="plain">فقط متن</option></select></label>
    <ToolButton label="فهرست نشانه‌دار" active={editor.isActive('bulletList')} action={() => { editor.chain().focus().toggleBulletList().run(); }}><List size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="فهرست شماره‌دار" active={editor.isActive('orderedList')} action={() => { editor.chain().focus().toggleOrderedList().run(); }}><ListOrdered size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="افزایش سطح فهرست" disabled={!editor.can().sinkListItem('listItem')} action={() => { editor.chain().focus().sinkListItem('listItem').run(); }}><IndentIncrease size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="کاهش سطح فهرست" disabled={!editor.can().liftListItem('listItem')} action={() => { editor.chain().focus().liftListItem('listItem').run(); }}><IndentDecrease size={17} aria-hidden="true" /></ToolButton>
    <LetterSearchDemo editor={editor} />
    <LetterImageInsertDemo editor={editor} />
    <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><Table2 size={17} aria-hidden="true" />جدول</summary><div role="group" aria-label="عملیات جدول" className="flex max-w-xl flex-wrap gap-1 border-t pt-2">
      <ToolButton label="درج جدول سه در سه" disabled={editor.isActive('table')} action={() => { editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); }}>درج جدول ۳×۳</ToolButton>
      <ToolButton label="افزودن ردیف پیش از ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addRowBefore().run(); }}>ردیف قبل</ToolButton>
      <ToolButton label="افزودن ردیف پس از ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addRowAfter().run(); }}>ردیف بعد</ToolButton>
      <ToolButton label="حذف ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().deleteRow().run(); }}>حذف ردیف</ToolButton>
      <ToolButton label="افزودن ستون پیش از ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addColumnBefore().run(); }}>ستون قبل</ToolButton>
      <ToolButton label="افزودن ستون پس از ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addColumnAfter().run(); }}>ستون بعد</ToolButton>
      <ToolButton label="حذف ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().deleteColumn().run(); }}>حذف ستون</ToolButton>
      <ToolButton label="تغییر وضعیت ردیف عنوان جدول" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().toggleHeaderRow().run(); }}>ردیف عنوان</ToolButton>
      <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">رنگ خانه<select aria-label="رنگ پس‌زمینه خانه‌های انتخاب‌شده" disabled={!editor.isActive('table')} value={cellAttrs.demoCellBackground ?? ''} className="min-h-[40px] bg-white disabled:opacity-40" onChange={event => { editor.chain().focus().setCellAttribute('demoCellBackground', event.currentTarget.value || null).run(); }}><option value="">پیش‌فرض</option><option value="white">سفید</option><option value="sky">آبی روشن</option><option value="teal">سبزآبی روشن</option><option value="amber">کرم روشن</option></select></label>
      <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">حاشیه خانه<select aria-label="ضخامت حاشیه خانه‌های انتخاب‌شده" disabled={!editor.isActive('table')} value={cellAttrs.demoCellBorder ?? ''} className="min-h-[40px] bg-white disabled:opacity-40" onChange={event => { editor.chain().focus().setCellAttribute('demoCellBorder', event.currentTarget.value || null).run(); }}><option value="">پیش‌فرض</option><option value="thin">نازک</option><option value="medium">متوسط</option><option value="thick">ضخیم</option></select></label>
      <ToolButton label="ادغام خانه‌های انتخاب‌شده" disabled={!editor.can().mergeCells()} action={() => { editor.chain().focus().mergeCells().run(); }}>ادغام خانه‌ها</ToolButton>
      <ToolButton label="تقسیم خانه ادغام‌شده" disabled={!editor.can().splitCell()} action={() => { editor.chain().focus().splitCell().run(); }}>تقسیم خانه</ToolButton>
      <ToolButton label="حذف جدول جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().deleteTable().run(); }}>حذف جدول</ToolButton>
    </div></details>
    <ToolButton label="بازگردانی" disabled={!editor.can().undo()} action={() => { editor.chain().focus().undo().run(); }}><Undo2 size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="انجام دوباره" disabled={!editor.can().redo()} action={() => { editor.chain().focus().redo().run(); }}><Redo2 size={17} aria-hidden="true" /></ToolButton>
  </div>;
}
export function LetterRichTextEditor({ initialText, initialDocument, onChange }: RichProps) {
  const [pasteMode, setPasteModeState] = useState<'rich' | 'plain'>('rich');
  const pasteModeRef = useRef<'rich' | 'plain'>('rich'); const inPlainPaste = useRef(false);
  const setPasteMode = (mode: 'rich' | 'plain') => { pasteModeRef.current = mode; setPasteModeState(mode); };
  const editor = useEditor({ extensions: demoLetterExtensions, content: initialDocument ?? demoLetterDocumentFromText(initialText), shouldRerenderOnTransaction: true, editorProps: { handlePaste: (view, event) => { if (pasteModeRef.current !== 'plain' || inPlainPaste.current) return false; const data = event.clipboardData; if (!data) return true; const text = data.getData('text/plain'); if (!text) return true; try { inPlainPaste.current = true; view.pasteText(text); } finally { inPlainPaste.current = false; } return true; }, attributes: { dir: 'rtl', role: 'textbox', 'aria-label': 'متن پیش‌نویس فرضی', 'aria-multiline': 'true', class: 'letter-rich-content min-h-[180px] p-4 outline-none focus-visible:ring-2 focus-visible:ring-sky-600' } }, onUpdate: ({ editor: instance }) => onChange(instance.getText({ blockSeparator: '\n' }), instance.getJSON()) });
  return <div className="overflow-hidden rounded-xl border border-slate-300 bg-white">{editor && <RichToolbar editor={editor} pasteMode={pasteMode} setPasteMode={setPasteMode} />}<EditorContent editor={editor} /></div>;
}
export function LetterRichTextView({ document }: { document: JSONContent }) {
  const editor = useEditor({ extensions: demoLetterExtensions, content: document, editable: false, editorProps: { attributes: { dir: 'rtl', class: 'letter-rich-content leading-7 text-slate-700' } } });
  React.useEffect(() => { if (editor && !editor.isDestroyed) editor.commands.setContent(document, { emitUpdate: false }); }, [editor, document]);
  return <EditorContent className="mt-2" editor={editor} />;
}
