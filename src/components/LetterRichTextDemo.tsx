import React, { useRef, useState } from 'react';
import { WORD_HIGHLIGHT_COLORS, WORD_HIGHLIGHT_LABELS } from './letterWordHighlight';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { LetterSearchDemo } from './LetterSearchDemo';
import { closeHistory } from '@tiptap/pm/history';
import { DemoRecipientHistoryStep, demoRecipientPromptPosition } from './letterInlineRecipient';
import { EditorInlineReferences, type InlineReferenceController } from './EditorInlineReferences';
import { EditorTableContextMenu, prepareDemoTableContext, type TableMenuPosition } from './EditorTableContextMenu';
import { demoTableSortInfo, sortDemoTable, type DemoTableSortMode } from './letterTableSort';
import { canMoveDemoTable, moveDemoTable } from './letterTableMove';
import { isInTable } from '@tiptap/pm/tables';
import { DemoInlineReferenceStep, applyDemoInlineReferenceHistory, demoInlineReferenceMatches, demoInlineReferenceDateStatus, syncDemoInlineReferenceAccessibility } from './letterInlineReference';
import type { DemoInlineReference } from '../sim/letterInlineReferenceDemo';
import type { InboxDemoItem } from '../sim/unifiedInboxDemo';
import { EditorRecipientSuggestions, type EditorSuggestionsController } from './EditorRecipientSuggestions';
import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { demoRecipientAddressParagraphs, type DemoRecipient } from '../sim/letterRecipientsDemo';
import { LetterPageSetupDemo } from './LetterPageLayoutDemo';
import { LetterPageRulers } from './LetterPageRulers';
import { LetterPagePreviewContext } from './LetterPageLayoutDemo';
import { isDemoFloatingPosition } from './letterFloatingImageGeometry';
import { readLetterViewPreferences, writeLetterViewPreferences, type LetterEditorViewPreferences } from './letterEditorViewPreferences';
import { LetterPlainTextDemo } from './LetterPlainTextDemo';
import { LetterWordImport } from './LetterWordImport';
import { LetterWordExportDemo } from './LetterWordExportDemo';
import { demoDocumentText, demoSelectedText, demoTextStats } from './letterEditorStats';
import { LetterBookmarks } from './LetterBookmarks';
import { goToDemoBookmarkLink, syncDemoBookmarkLinksInPreview } from './letterBookmarkLink';
import { LetterDocumentOutline } from './LetterDocumentOutline';
import { canInsertDemoWordToc, insertDemoWordToc } from './letterWordTableOfContents';
import { insertDemoTableOfContents, planDemoTableOfContents } from './letterTableOfContents';
import { canInsertDemoPageBreak, insertDemoPageBreak } from './letterPageBreak';
import { canInsertDemoHorizontalRule, insertDemoHorizontalRule } from './letterHorizontalRule';
import { LetterFormatPanel } from './LetterFormatPanel';
import { LetterTableBorderPresets } from './LetterTableBorderPresets';
import { LetterCellBorderControls } from './LetterCellBorderControls';
import { LetterTableGrid } from './LetterTableGrid';
import { LetterImageInsertDemo } from './LetterImageInsertDemo';
import { demoLetterExtensions, demoLetterDocumentFromText, DEMO_SYMBOLS, DEMO_LINE_HEIGHTS, DEMO_PARAGRAPH_SPACING, setDemoBlockAttribute, setDemoBlockStyle, getDemoBlockStyle, getDemoCellAttribute, setDemoCellAttribute, selectDemoTableRange, type DemoBlockAttribute } from './letterEditorSchema';
import type { JSONContent } from '@tiptap/core';
import { demoPageDimensions, type DemoPageLayout } from '../sim/letterPageLayoutDemo';
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Italic, Underline as UnderlineIcon, Strikethrough, RemoveFormatting, Superscript as SuperscriptIcon, Subscript as SubscriptIcon, List, ListOrdered, Redo2, Undo2, Table2, IndentIncrease, IndentDecrease, Languages } from 'lucide-react';

const buttonStyle = 'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 text-sm font-bold hover:bg-sky-50 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700';

type RichProps = { onReady?: (sheet: HTMLElement) => void; items: InboxDemoItem[]; currentId: string; inlineReferences: DemoInlineReference[]; onInlineReferences: (value: DemoInlineReference[]) => void; onOpenReference: (id: string) => void; cc: string; sender: string; copyEditor: React.ReactNode; senderEditor: React.ReactNode; attachmentHeader: React.ReactNode; validateRecipientHistory: (steps: DemoRecipientHistoryStep[]) => boolean; applyRecipientHistory: (steps: DemoRecipientHistoryStep[]) => void; onHistoryConflict: () => void; letterId: string | null; recipients: DemoRecipient[]; fallbackSalutation: string; initialText: string; initialDocument?: JSONContent; pageLayout: DemoPageLayout; onPageLayoutChange: (layout: DemoPageLayout) => void; onChange: (plain: string, document: JSONContent) => void };
function ToolButton({ label, active, disabled, action, children }: { label: string; active?: boolean; disabled?: boolean; action: () => void; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active === undefined ? undefined : active} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={action} className={`${buttonStyle} ${active ? 'bg-sky-100 text-sky-900' : 'bg-white text-slate-700'}`}>{children}</button>;
}
function ToolbarGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <details className="min-w-0 rounded-lg border border-slate-200 bg-white open:border-sky-300" onToggle={event => {
    if (!event.currentTarget.open) event.currentTarget.querySelectorAll('details[open]').forEach(panel => { (panel as HTMLDetailsElement).open = false; });
  }}>
    <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm font-bold text-slate-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700">{title}<span aria-hidden="true" className="text-slate-500">▾</span></summary>
    <div role="group" aria-label={`ابزار ${title}`} className="flex min-w-0 flex-wrap items-start gap-2 border-t border-slate-200 p-2">{children}</div>
  </details>;
}
function RichToolbar({ openSearchRef, openTableMenu, viewPreferences, setViewPreferences, cc, sender, letterId, editor, pageLayout, onPageLayoutChange, pasteMode, setPasteMode, recipients, fallbackSalutation }: { openSearchRef: React.MutableRefObject<() => void>; openTableMenu: () => void; viewPreferences: LetterEditorViewPreferences; setViewPreferences: (preferences: LetterEditorViewPreferences) => void; cc: string; sender: string; letterId: string | null; recipients: DemoRecipient[]; fallbackSalutation: string; editor: Editor; pageLayout: DemoPageLayout; onPageLayoutChange: (layout: DemoPageLayout) => void; pasteMode: 'rich' | 'plain'; setPasteMode: (mode: 'rich' | 'plain') => void }) {
  const [selectedTab, setSelectedTab] = useState('home');
  const tabId = React.useId();
  const filesRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLDivElement>(null);
  const [searchRequest, setSearchRequest] = useState(0);
  const [sortMode, setSortMode] = useState<DemoTableSortMode>('text');
  const inTable = editor.isActive('table');
  const tabs = [{ id: 'home', label: 'خانه' }, { id: 'edit', label: 'ویرایش' }, { id: 'insert', label: 'درج' }, { id: 'format', label: 'قالب‌بندی' }, { id: 'layout', label: 'چیدمان صفحه' }, { id: 'view', label: 'نمایش' }, { id: 'files', label: 'ابزارها و فایل' }, ...(inTable ? [{ id: 'table', label: 'جدول جاری' }] : [])];
  const activeTab = selectedTab === 'table' && !inTable ? 'home' : selectedTab;
  const contentsInfo = activeTab === 'insert' ? planDemoTableOfContents(editor.state) : null;
  const sortInfo = activeTab === 'table' ? demoTableSortInfo(editor.state, sortMode) : { ok: false as const, reason: '' };
  React.useEffect(() => { if (!inTable && selectedTab === 'table') setSelectedTab('home'); }, [inTable, selectedTab]);
  const selectTab = (id: string) => {
    if (activeTab === 'files' && id !== 'files') filesRef.current?.querySelectorAll('details[open]').forEach(panel => { (panel as HTMLDetailsElement).open = false; });
    if (activeTab === 'edit' && id !== 'edit') editRef.current?.querySelectorAll('details[open]').forEach(panel => { (panel as HTMLDetailsElement).open = false; });
    setSelectedTab(id);
  };
  openSearchRef.current = () => { selectTab('edit'); setSearchRequest(value => value + 1); };
  const tabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex(tab => tab.id === activeTab);
    let next = index;
    if (event.key === 'ArrowLeft') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowRight') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault(); selectTab(tabs[next].id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  const blockAttrs = editor.isActive('heading') ? editor.getAttributes('heading') : editor.getAttributes('paragraph');
  const formatBlock = (key: DemoBlockAttribute, value: string | null) => { editor.chain().focus().command(({ tr }) => setDemoBlockAttribute(tr, key, value)).run(); };
  const { $from } = editor.state.selection;
  let listType: 'bulletList' | 'orderedList' | null = null;
  for (let depth = $from.depth; depth > 0; depth--) { const name = $from.node(depth).type.name; if (name === 'bulletList' || name === 'orderedList') { listType = name; break; } }
  const listStyle = listType ? editor.getAttributes(listType).demoListStyle ?? '' : '';
  return <div className="space-y-2 border-b bg-slate-50 p-2" role="group" aria-label="ابزار نگارش پیش‌نویس نمونه">
    <div role="tablist" aria-label="زبانه‌های ویرایش نامه" onKeyDown={tabKeyDown} className="flex min-w-0 gap-1 overflow-x-auto border-b border-slate-200" dir="rtl">
      {tabs.map(tab => <button key={tab.id} type="button" role="tab" id={`${tabId}-${tab.id}`} aria-controls={`${tabId}-${tab.id}-panel`} aria-selected={activeTab === tab.id} tabIndex={activeTab === tab.id ? 0 : -1} onClick={() => selectTab(tab.id)} className={`min-h-[44px] shrink-0 rounded-t-lg border-b-2 px-4 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 ${activeTab === tab.id ? 'border-sky-700 bg-white text-sky-900' : 'border-transparent text-slate-600 hover:bg-white'}`}>{tab.label}</button>)}
    </div>
    <div role="tabpanel" id={`${tabId}-home-panel`} aria-labelledby={`${tabId}-home`} hidden={activeTab !== 'home'}>
    <div className="flex flex-wrap items-center gap-2 pb-2"><ToolButton label="درج خطاب گیرندگان در محل مکان‌نما" disabled={!recipients.length} action={() => { editor.chain().focus().insertContent(demoRecipientAddressParagraphs(recipients, fallbackSalutation)).run(); }}>درج خطاب گیرندگان</ToolButton><span className="text-xs leading-5 text-slate-600">متن درج‌شده قابل ویرایش است و با تغییر گیرندگان خودکار بازنویسی نمی‌شود.</span></div>
    <div role="group" aria-label="ابزار پرکاربرد" className="flex min-w-0 flex-wrap items-center gap-1 rounded-lg bg-white p-1">
    <ToolButton label="بازگردانی" disabled={!editor.can().undo()} action={() => { editor.chain().focus().undo().run(); }}><Undo2 size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="انجام دوباره" disabled={!editor.can().redo()} action={() => { editor.chain().focus().redo().run(); }}><Redo2 size={17} aria-hidden="true" /></ToolButton>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">سبک بند<select title="در بند نخست هر مورد فهرست، سبک عنوان قابل اعمال نیست" aria-label="سبک بند جاری یا بندهای انتخاب‌شده" className="min-h-[40px] bg-white" value={getDemoBlockStyle(editor.state.tr)} onChange={event => { const level = Number(event.currentTarget.value) as 0 | 1 | 2 | 3; editor.chain().focus().command(({ tr }) => setDemoBlockStyle(tr, level)).run(); }}><option value="mixed" disabled>سبک‌های متفاوت</option><option value="other" disabled>عنوان دیگر</option><option value="0">متن عادی</option><option value="1">عنوان ۱</option><option value="2">عنوان ۲</option><option value="3">عنوان ۳</option></select></label>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">قلم<select aria-label="قلم متن" className="min-h-[40px] max-w-32 bg-white" value={['B Mitra', 'Vazirmatn', 'Tahoma', 'Arial', 'Georgia'].includes(editor.getAttributes('textStyle').fontFamily) ? editor.getAttributes('textStyle').fontFamily : ''} onChange={event => { const font = event.currentTarget.value; if (font) editor.chain().focus().setFontFamily(font).run(); else editor.chain().focus().unsetFontFamily().run(); }}><option value="">پیش‌فرض</option><option value="B Mitra">B Mitra (در صورت نصب)</option><option value="Vazirmatn">وزیرمتن</option><option value="Tahoma">تاهوما، در صورت نصب</option><option value="Arial">آریال، در صورت نصب</option><option value="Georgia">جورجیا، در صورت نصب</option></select></label>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">اندازه<select aria-label="اندازه قلم" className="min-h-[40px] bg-white" value={editor.getAttributes('textStyle').fontSize ?? ''} onChange={event => { const size = event.currentTarget.value; if (size) editor.chain().focus().setFontSize(size).run(); else editor.chain().focus().unsetFontSize().run(); }}><option value="">پیش‌فرض</option>{(() => { const value = editor.getAttributes('textStyle').fontSize; return typeof value === 'string' && /^(?:[6-9]|[1-6]\d|7[0-2])(?:\.5)?pt$/.test(value) && !['12pt', '13.5pt', '14pt'].includes(value) ? <option value={value}>{value} (واردشده)</option> : null; })()}{[12, 13.5, 14].map(n => <option key={`${n}pt`} value={`${n}pt`}>{new Intl.NumberFormat('fa-IR').format(n)} پوینت</option>)}{[12, 14, 16, 18, 20, 24, 28].map(n => <option key={n} value={`${n}px`}>{new Intl.NumberFormat('fa-IR').format(n)}</option>)}</select></label>
    <ToolButton label="درشت" active={editor.isActive('bold')} action={() => { editor.chain().focus().toggleBold().run(); }}><Bold size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="مورب" active={editor.isActive('italic')} action={() => { editor.chain().focus().toggleItalic().run(); }}><Italic size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="زیرخط" active={editor.isActive('underline')} action={() => { editor.chain().focus().toggleUnderline().run(); }}><UnderlineIcon size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز راست" active={editor.isActive({ textAlign: 'right' })} action={() => { editor.chain().focus().setTextAlign('right').run(); }}><AlignRight size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز وسط" active={editor.isActive({ textAlign: 'center' })} action={() => { editor.chain().focus().setTextAlign('center').run(); }}><AlignCenter size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز چپ" active={editor.isActive({ textAlign: 'left' })} action={() => { editor.chain().focus().setTextAlign('left').run(); }}><AlignLeft size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="تراز دوطرفه" active={editor.isActive({ textAlign: 'justify' })} action={() => { editor.chain().focus().setTextAlign('justify').run(); }}><AlignJustify size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="فهرست نشانه‌دار" active={editor.isActive('bulletList')} action={() => { editor.chain().focus().toggleBulletList().run(); }}><List size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="فهرست شماره‌دار" active={editor.isActive('orderedList')} action={() => { editor.chain().focus().toggleOrderedList().run(); }}><ListOrdered size={17} aria-hidden="true" /></ToolButton>
    </div>
    <div className="mt-2"><ToolbarGroup title="متن و بند">
    <span className="text-xs text-slate-600">عنوان برای بند نخست هر مورد فهرست اعمال نمی‌شود.</span>
    <ToolButton label="پاک‌کردن قالب متن انتخاب‌شده یا متن بعدی" action={() => { editor.chain().focus().unsetAllMarks().run(); }}><RemoveFormatting size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="خط‌خورده" active={editor.isActive('strike')} action={() => { editor.chain().focus().toggleStrike().run(); }}><Strikethrough size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="بالانویس" active={editor.isActive('superscript')} action={() => { editor.chain().focus().toggleSuperscript().run(); }}><SuperscriptIcon size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="پایین‌نویس" active={editor.isActive('subscript')} action={() => { editor.chain().focus().toggleSubscript().run(); }}><SubscriptIcon size={17} aria-hidden="true" /></ToolButton>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">برجسته‌سازی<select aria-label="رنگ برجسته‌سازی متن" className="min-h-[40px] max-w-28 bg-white" value={['#fef08a', '#bbf7d0', '#bae6fd', '#fecdd3', ...Object.values(WORD_HIGHLIGHT_COLORS)].includes(editor.getAttributes('highlight').color) ? editor.getAttributes('highlight').color : ''} onChange={event => { const color = event.currentTarget.value; if (color) editor.chain().focus().setHighlight({ color }).run(); else editor.chain().focus().unsetHighlight().run(); }}><option value="">بدون رنگ</option><option value="#fef08a">زرد</option><option value="#bbf7d0">سبز</option><option value="#bae6fd">آبی</option><option value="#fecdd3">صورتی</option>{Object.entries(WORD_HIGHLIGHT_COLORS).map(([name, color]) => <option key={name} value={color}>Word · {WORD_HIGHLIGHT_LABELS[name as keyof typeof WORD_HIGHLIGHT_LABELS]}</option>)}</select></label>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">رنگ<select aria-label="رنگ متن" className="min-h-[40px] max-w-24 bg-white" value={editor.getAttributes('textStyle').color ?? ''} onChange={event => { const color = event.currentTarget.value; if (color) editor.chain().focus().setColor(color).run(); else editor.chain().focus().unsetColor().run(); }}><option value="">پیش‌فرض</option><option value="#0f172a">تیره</option><option value="#0369a1">آبی</option><option value="#0f766e">سبزآبی</option><option value="#b91c1c">قرمز</option></select></label>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">فاصله خطوط<select aria-label="فاصله خطوط بند انتخاب‌شده" className="min-h-[40px] bg-white" value={blockAttrs.demoLineHeight ?? ''} onChange={event => formatBlock('demoLineHeight', event.currentTarget.value || null)}><option value="">پیش‌فرض</option>{DEMO_LINE_HEIGHTS.map(value => <option key={value} value={value}>{value.replace(/[0-9]/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])}</option>)}</select></label>
    {([['demoSpaceBefore', 'فاصله پیش از بند'], ['demoSpaceAfter', 'فاصله پس از بند']] as const).map(([key, label]) => <label key={key} className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">{label}<select aria-label={label} className="min-h-[40px] bg-white" value={blockAttrs[key] ?? ''} onChange={event => formatBlock(key, event.currentTarget.value || null)}><option value="">پیش‌فرض</option>{DEMO_PARAGRAPH_SPACING.map(value => <option key={value} value={value}>{new Intl.NumberFormat('fa-IR').format(Number.parseInt(value, 10))} پیکسل</option>)}</select></label>)}
    <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><Languages size={17} aria-hidden="true" />نویسه و جهت</summary><div className="flex max-w-xl flex-wrap gap-1 border-t pt-2" role="group" aria-label="نویسه‌ها و جهت بند">{DEMO_SYMBOLS.map(symbol => <ToolButton key={symbol.label} label={`درج ${symbol.label}`} action={() => { editor.chain().focus().insertContent({ type: 'text', text: symbol.text }).run(); }}>{symbol.label}</ToolButton>)}<ToolButton label="جهت راست به چپ بند" active={blockAttrs.demoDirection === 'rtl'} action={() => formatBlock('demoDirection', 'rtl')}>راست‌به‌چپ</ToolButton><ToolButton label="جهت چپ به راست بند" active={blockAttrs.demoDirection === 'ltr'} action={() => formatBlock('demoDirection', 'ltr')}>چپ‌به‌راست</ToolButton><ToolButton label="جهت پیش‌فرض بند" action={() => formatBlock('demoDirection', null)}>جهت پیش‌فرض</ToolButton></div></details>
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">نوع فهرست<select aria-label="نوع نشانه یا شماره فهرست جاری" className="min-h-[40px] bg-white disabled:opacity-40" disabled={!listType} value={listStyle} onChange={event => { if (listType) editor.chain().focus().updateAttributes(listType, { demoListStyle: event.currentTarget.value || null }).run(); }}><option value="">پیش‌فرض</option>{listType === 'bulletList' && <><option value="disc">دایره توپر</option><option value="circle">دایره توخالی</option><option value="square">مربع</option></>}{listType === 'orderedList' && <><option value="decimal">عدد لاتین</option><option value="persian">عدد فارسی</option><option value="lower-alpha">حروف لاتین</option></>}</select></label>
    <ToolButton label="افزایش سطح فهرست" disabled={!editor.can().sinkListItem('listItem')} action={() => { editor.chain().focus().sinkListItem('listItem').run(); }}><IndentIncrease size={17} aria-hidden="true" /></ToolButton>
    <ToolButton label="کاهش سطح فهرست" disabled={!editor.can().liftListItem('listItem')} action={() => { editor.chain().focus().liftListItem('listItem').run(); }}><IndentDecrease size={17} aria-hidden="true" /></ToolButton>
      </ToolbarGroup></div></div>
    <div ref={editRef} role="tabpanel" id={`${tabId}-edit-panel`} aria-labelledby={`${tabId}-edit`} hidden={activeTab !== 'edit'}>
      <div className="flex flex-wrap items-start gap-2 pb-2" role="group" aria-label="ابزار ویرایش متن">
        <ToolButton label="بازگردانی ویرایش" disabled={!editor.can().undo()} action={() => { editor.chain().focus().undo().run(); }}>بازگردانی</ToolButton>
        <ToolButton label="انجام دوباره ویرایش" disabled={!editor.can().redo()} action={() => { editor.chain().focus().redo().run(); }}>انجام دوباره</ToolButton>
        <ToolButton label="انتخاب همه متن و محتوای ویرایشگر" action={() => { editor.chain().focus().selectAll().run(); }}>انتخاب همه</ToolButton>
        <LetterSearchDemo editor={editor} openRequest={searchRequest} />
      </div>
      <p className="text-xs leading-6 text-slate-600">برای برش، کپی و چسباندن از میانبرها یا منوی مرورگر استفاده کنید. در متن ویرایشگر، Ctrl+H جست‌وجو را باز می‌کند؛ در برخی مرورگرها میانبر ممکن است در اختیار مرورگر باشد.</p>
    </div>
    <div role="tabpanel" id={`${tabId}-format-panel`} aria-labelledby={`${tabId}-format`} hidden={activeTab !== 'format'}><LetterFormatPanel editor={editor} /></div>
    <div role="tabpanel" id={`${tabId}-insert-panel`} aria-labelledby={`${tabId}-insert`} hidden={activeTab !== 'insert'}>
      <div className="flex flex-wrap items-start gap-2">
    <LetterImageInsertDemo editor={editor} />
    <LetterBookmarks editor={editor} />
    <div className="flex max-w-xs flex-col gap-1"><ToolButton label="درج فهرست مطالب ثابت" disabled={!editor.isEditable || !contentsInfo?.ok} action={() => { insertDemoTableOfContents(editor); }}>درج فهرست مطالب ثابت</ToolButton><span className="text-xs leading-5 text-slate-600">رونوشت متنی عنوان‌های ۱ تا ۳، شامل عنوان‌های جدول؛ بندهای معمولی و قابل ویرایش در Word، بدون پیوند، شماره صفحه یا به‌روزرسانی خودکار. عنوان‌های خالی نادیده گرفته می‌شوند؛ برای تازه‌سازی، فهرست قبلی را حذف و دوباره درج کنید.</span>{contentsInfo && !contentsInfo.ok && <span role="status" className="text-xs leading-5 text-amber-800">{contentsInfo.reason}</span>}</div>
    <div className="flex max-w-xs flex-col gap-1"><ToolButton label="درج فهرست پویای Word" disabled={!editor.isEditable || !canInsertDemoWordToc(editor.state)} action={() => { insertDemoWordToc(editor); }}>فهرست پویای Word</ToolButton><span className="text-xs leading-5 text-slate-600">در بند خالی بدنهٔ اصلی درج کنید. اینجا فقط جای فهرست است؛ در Word پس از بازکردن، به‌روزرسانی فهرست را تأیید کنید یا از Update Table استفاده کنید. شماره صفحه و پیوندها به Word یا برنامه مقصد وابسته‌اند؛ این درخواست ممکن است سایر فیلدهای سند را نیز به‌روزرسانی کند.</span></div>
    <div className="flex max-w-xs flex-col gap-1"><ToolButton label="درج خط افقی" disabled={!canInsertDemoHorizontalRule(editor.state) || !editor.can().setHorizontalRule()} action={() => { insertDemoHorizontalRule(editor); }}>درج خط افقی</ToolButton><span className="text-xs leading-5 text-slate-600">مکان‌نما را در یک بند متن یا خانهٔ جدول بگذارید. خط، جداکننده است و شکست صفحه نیست.</span></div>
    <div className="flex max-w-xs flex-col gap-1"><ToolButton label="درج شکست صفحه دستی" disabled={!canInsertDemoPageBreak(editor.state) || !editor.can().insertContent({ type: 'demoPageBreak' })} action={() => { insertDemoPageBreak(editor); }}>شکست صفحه</ToolButton><span className="text-xs leading-5 text-slate-600">فقط در بند اصلی؛ در Word محتوای بعدی از صفحه بعد شروع می‌شود. نمای ویرایش فقط نشانگر است و صفحه‌بندی واقعی ندارد.</span></div>
    <details className="rounded-lg border border-slate-200 bg-white p-1"><summary className="flex min-h-[44px] cursor-pointer items-center gap-1 px-2 text-sm font-bold text-slate-700"><Table2 size={17} aria-hidden="true" />جدول</summary><div role="group" aria-label="عملیات جدول" className="flex max-w-xl flex-wrap gap-1 border-t pt-2">
      <LetterTableGrid editor={editor} />
      <ToolButton label="درج جدول سه در سه" disabled={editor.isActive('table')} action={() => { editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); }}>درج جدول ۳×۳</ToolButton>
      <ToolButton label="افزودن ردیف پیش از ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addRowBefore().run(); }}>ردیف قبل</ToolButton>
      <ToolButton label="افزودن ردیف پس از ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addRowAfter().run(); }}>ردیف بعد</ToolButton>
      <ToolButton label="حذف ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().deleteRow().run(); }}>حذف ردیف</ToolButton>
      <ToolButton label="افزودن ستون پیش از ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addColumnBefore().run(); }}>ستون قبل</ToolButton>
      <ToolButton label="افزودن ستون پس از ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addColumnAfter().run(); }}>ستون بعد</ToolButton>
      <ToolButton label="حذف ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().deleteColumn().run(); }}>حذف ستون</ToolButton>
      <ToolButton label="تغییر وضعیت ردیف عنوان جدول" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().toggleHeaderRow().run(); }}>ردیف عنوان</ToolButton>
      <ToolButton label="تغییر وضعیت ستون اول عنوان جدول" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().toggleHeaderColumn().run(); }}>ستون اول عنوان</ToolButton>
      <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">تراز عمودی<select aria-label="تراز عمودی خانه‌های انتخاب‌شده" disabled={!editor.isActive('table')} value={getDemoCellAttribute(editor.state, 'demoCellVerticalAlign')} className="min-h-[40px] bg-white disabled:opacity-40" onChange={event => { const value = event.currentTarget.value || null; editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, 'demoCellVerticalAlign', value)).run(); }}><option value="mixed" disabled>مقادیر متفاوت</option><option value="">پیش‌فرض</option><option value="top">بالا</option><option value="middle">وسط</option><option value="bottom">پایین</option></select></label>
      <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">رنگ خانه<select aria-label="رنگ پس‌زمینه خانه‌های انتخاب‌شده" disabled={!editor.isActive('table')} value={getDemoCellAttribute(editor.state, 'demoCellBackground')} className="min-h-[40px] bg-white disabled:opacity-40" onChange={event => { const value = event.currentTarget.value || null; editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, 'demoCellBackground', value)).run(); }}><option value="mixed" disabled>مقادیر متفاوت</option><option value="">پیش‌فرض</option><option value="white">سفید</option><option value="sky">آبی روشن</option><option value="teal">سبزآبی روشن</option><option value="amber">کرم روشن</option></select></label>
      <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">حاشیه خانه<select aria-label="ضخامت حاشیه خانه‌های انتخاب‌شده" disabled={!editor.isActive('table')} value={getDemoCellAttribute(editor.state, 'demoCellBorder')} className="min-h-[40px] bg-white disabled:opacity-40" onChange={event => { const value = event.currentTarget.value || null; editor.chain().focus().command(({ state, tr }) => setDemoCellAttribute(state, tr, 'demoCellBorder', value)).run(); }}><option value="mixed" disabled>مقادیر متفاوت</option><option value="">پیش‌فرض</option><option value="thin">نازک</option><option value="medium">متوسط</option><option value="thick">ضخیم</option></select></label>
      <LetterCellBorderControls editor={editor} />
      <span className="max-w-xs text-xs leading-5 text-slate-600">تنظیم خط روی چهار ضلع خانه‌های انتخاب‌شده اعمال می‌شود؛ مرز مشترک خانه‌ها ممکن است متفاوت نمایش داده شود.</span>
      <ToolButton label="ادغام خانه‌های انتخاب‌شده" disabled={!editor.can().mergeCells()} action={() => { editor.chain().focus().mergeCells().run(); }}>ادغام خانه‌ها</ToolButton>
      <ToolButton label="تقسیم خانه ادغام‌شده" disabled={!editor.can().splitCell()} action={() => { editor.chain().focus().splitCell().run(); }}>تقسیم خانه</ToolButton>
      <ToolButton label="حذف جدول جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().deleteTable().run(); }}>حذف جدول</ToolButton>
    </div></details>
      </div></div>
    <div role="tabpanel" id={`${tabId}-layout-panel`} aria-labelledby={`${tabId}-layout`} hidden={activeTab !== 'layout'}><LetterPageSetupDemo layout={pageLayout} onChange={onPageLayoutChange} /></div>
    <div role="tabpanel" id={`${tabId}-view-panel`} aria-labelledby={`${tabId}-view`} hidden={activeTab !== 'view'}><div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex flex-wrap gap-x-5 gap-y-1" role="group" aria-label="گزینه‌های نمایش ویرایشگر">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-sky-700" checked={viewPreferences.rulers} onChange={event => setViewPreferences({ ...viewPreferences, rulers: event.currentTarget.checked })} />خط‌کش‌ها</label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-sky-700" checked={viewPreferences.margins} onChange={event => setViewPreferences({ ...viewPreferences, margins: event.currentTarget.checked })} />خطوط حاشیه</label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-sky-700" checked={viewPreferences.grid} onChange={event => setViewPreferences({ ...viewPreferences, grid: event.currentTarget.checked })} />گرید صفحه</label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-sky-700" checked={viewPreferences.insertionMarker} onChange={event => setViewPreferences({ ...viewPreferences, insertionMarker: event.currentTarget.checked })} />نشانگر محل رهاسازی متن</label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-sky-700" checked={viewPreferences.imageAlignmentGuide} onChange={event => setViewPreferences({ ...viewPreferences, imageAlignmentGuide: event.currentTarget.checked })} />راهنمای تراز هنگام تغییر اندازه تصویر و جابه‌جایی شناور</label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-sky-700" checked={viewPreferences.imageAlignmentSnap} onChange={event => setViewPreferences({ ...viewPreferences, imageAlignmentSnap: event.currentTarget.checked })} />چسبیدن هنگام کشیدن لبه تصویر یا جابه‌جایی شناور</label>
      </div><p className="mt-1 text-xs leading-5 text-slate-600">تنظیم‌ها در صورت مجازبودن در این مرورگر نگهداری می‌شوند و خطوط راهنما در Word ظاهر نمی‌شوند. گرید فقط محدوده برگه شماتیک را نشان می‌دهد. راهنما و چسبندگی هنگام تغییر عرض تصویر یا جابه‌جایی شناور مستقل از هم کار می‌کنند؛ تراز با حاشیه‌ها، مرکز محدوده متن و تصویرهای دیگر و در حالت شناور با جدول‌ها بررسی می‌شود. چسبندگی فقط هنگام کشیدن اعمال می‌شود؛ کلیدهای جهت بدون چسبندگی‌اند. موقعیت شناور ثبت‌شده به Word منتقل می‌شود، ولی نتیجه به صفحه‌بندی وابسته است.</p>
    <LetterDocumentOutline editor={editor} />
    </div></div>
    <div ref={filesRef} role="tabpanel" id={`${tabId}-files-panel`} aria-labelledby={`${tabId}-files`} hidden={activeTab !== 'files'}>
      <div className="flex flex-wrap items-start gap-2">
    <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">چسباندن<select aria-label="شیوه چسباندن متن" value={pasteMode} className="min-h-[40px] bg-white" onChange={event => setPasteMode(event.currentTarget.value === 'plain' ? 'plain' : 'rich')}><option value="rich">قالب پشتیبانی‌شده</option><option value="plain">فقط متن</option></select></label>
    <LetterPlainTextDemo editor={editor} />
    <LetterWordImport editor={editor} />
    <LetterWordExportDemo sender={sender} cc={cc} editor={editor} pageLayout={pageLayout} letterId={letterId} />
      </div></div>
    {inTable && <div role="tabpanel" id={`${tabId}-table-panel`} aria-labelledby={`${tabId}-table`} hidden={activeTab !== 'table'}><div role="group" aria-label="ابزار سریع جدول جاری" className="flex min-w-0 flex-wrap items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 p-2">
      <span className="px-1 text-xs font-bold text-teal-900">جدول جاری</span>
      <ToolButton label="بازکردن تنظیمات جدول" action={openTableMenu}>تنظیمات جدول</ToolButton>
      <ToolButton label="انتخاب ردیف جاری" action={() => { editor.chain().focus().command(({ state, tr }) => selectDemoTableRange(state, tr, 'row')).run(); }}>انتخاب ردیف</ToolButton>
      <ToolButton label="انتخاب ستون جاری" action={() => { editor.chain().focus().command(({ state, tr }) => selectDemoTableRange(state, tr, 'column')).run(); }}>انتخاب ستون</ToolButton>
      <ToolButton label="انتخاب کل جدول" action={() => { editor.chain().focus().command(({ state, tr }) => selectDemoTableRange(state, tr, 'table')).run(); }}>انتخاب جدول</ToolButton>
      <ToolButton label="انتقال جدول پیش از بلوک قبلی" disabled={!canMoveDemoTable(editor.state, -1)} action={() => { moveDemoTable(editor.view, -1); editor.view.focus(); }}>جدول بالاتر</ToolButton>
      <ToolButton label="انتقال جدول پس از بلوک بعدی" disabled={!canMoveDemoTable(editor.state, 1)} action={() => { moveDemoTable(editor.view, 1); editor.view.focus(); }}>جدول پایین‌تر</ToolButton>
      <ToolButton label="افزودن ردیف پس از ردیف جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addRowAfter().run(); }}>ردیف بعد</ToolButton>
      <ToolButton label="افزودن ستون پس از ستون جاری" disabled={!editor.isActive('table')} action={() => { editor.chain().focus().addColumnAfter().run(); }}>ستون بعد</ToolButton>
      <ToolButton label="ادغام خانه‌های انتخاب‌شده" disabled={!editor.can().mergeCells()} action={() => { editor.chain().focus().mergeCells().run(); }}>ادغام خانه‌ها</ToolButton>
      <ToolButton label="تقسیم خانه ادغام‌شده" disabled={!editor.can().splitCell()} action={() => { editor.chain().focus().splitCell().run(); }}>تقسیم خانه</ToolButton>
      <label className="flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-2 text-xs font-bold">روش مرتب‌سازی<select aria-label="روش مرتب‌سازی جدول" className="min-h-[40px] bg-white" value={sortMode} onChange={event => setSortMode(event.currentTarget.value === 'numeric' ? 'numeric' : event.currentTarget.value === 'jalali' ? 'jalali' : event.currentTarget.value === 'gregorian' ? 'gregorian' : 'text')}><option value="text">متنی فارسی</option><option value="numeric">عدد اعشاری</option><option value="jalali">تاریخ شمسی</option><option value="gregorian">تاریخ میلادی</option></select></label>
      <ToolButton label="مرتب‌سازی صعودی جدول بر اساس ستون جاری" disabled={!sortInfo.ok} action={() => { sortDemoTable(editor.view, 'ascending', sortMode); editor.view.focus(); }}>مرتب‌سازی صعودی</ToolButton>
      <ToolButton label="مرتب‌سازی نزولی جدول بر اساس ستون جاری" disabled={!sortInfo.ok} action={() => { sortDemoTable(editor.view, 'descending', sortMode); editor.view.focus(); }}>مرتب‌سازی نزولی</ToolButton>
      <span className="px-1 text-xs leading-5 text-teal-900" role="status">{sortInfo.ok ? `ستون ${new Intl.NumberFormat('fa-IR').format(sortInfo.column)}؛ ${sortInfo.header ? 'ردیف عنوان ثابت می‌ماند' : 'بدون ردیف عنوان'}؛ همهٔ ردیف‌های داده مرتب می‌شوند و خانه‌های خالی در انتها می‌مانند. ${sortMode === 'numeric' ? 'عدد صحیح یا اعشاری با رقم فارسی، عربی یا لاتین؛ تاریخ، درصد و واحد پشتیبانی نمی‌شوند.' : sortMode === 'jalali' ? 'همه مقادیر به‌صراحت شمسی در نظر گرفته می‌شوند؛ تشخیص خودکار تقویم انجام نمی‌شود.' : sortMode === 'gregorian' ? 'همه مقادیر به‌صراحت میلادی در نظر گرفته می‌شوند؛ تشخیص خودکار تقویم انجام نمی‌شود.' : 'مقایسه متنی فارسی با ترتیب طبیعی رقم‌هاست، نه مرتب‌سازی عددی اعشاری یا تاریخ.'}` : sortInfo.reason}</span>
      {sortMode === 'numeric' && <span className="px-1 text-xs leading-5 text-teal-900">اعشار با «٫» یا نقطه و هزارگان با «٬» یا ویرگولِ گروه‌های سه‌رقمی پذیرفته می‌شود؛ حداکثر ۱۲۸ نویسه، بدون درصد، واحد یا تاریخ.</span>}
      {sortMode === 'jalali' && <span className="px-1 text-xs leading-5 text-teal-900">تاریخ شمسی سال/ماه/روز، مانند ۱۴۰۳/۱۲/۳۰، با رقم فارسی، عربی یا لاتین. سال ۱۲۰۰ تا ۱۶۰۰ شمسی فرض می‌شود؛ تقویم خودکار تشخیص داده نمی‌شود و زمان و قالب‌های دیگر پذیرفته نمی‌شوند.</span>}
      {sortMode === 'gregorian' && <span className="px-1 text-xs leading-5 text-teal-900">تاریخ میلادی سال/ماه/روز یا سال-ماه-روز، مانند 2024-02-29، با رقم فارسی، عربی یا لاتین و سال ۱۰۰۰ تا ۹۹۹۹؛ زمان و تقویم مختلط پشتیبانی نمی‌شوند. تقویم خودکار تشخیص داده نمی‌شود.</span>}
      <LetterCellBorderControls editor={editor} />
      <LetterTableBorderPresets editor={editor} />
      <span className="px-1 text-xs text-teal-900">رنگ و نوع خط برای چهار ضلع خانه‌های انتخاب‌شده است؛ مرز مشترک ممکن است متفاوت نمایش داده شود.</span>
      <span className="px-1 text-xs text-teal-900">برای تغییر عرض، لبه چپ خانه و برای حداقل ارتفاع، لبه پایین ردیف را بکشید؛ متن بلند ردیف را گسترش می‌دهد. مرزهای کاملاً ادغام‌شده دستگیره ندارند. جدول سطح اصلی را از دستگیره بکشید یا از دکمه‌ها استفاده کنید؛ جابه‌جایی در جریان متن است.</span>
    </div></div>}
  </div>;
}
function LetterTextStatistics({ editor }: { editor: Editor }) {
  const total = demoTextStats(demoDocumentText(editor.state.doc));
  const selectedText = demoSelectedText(editor.state.doc, editor.state.selection);
  const selected = selectedText === null ? null : demoTextStats(selectedText);
  const number = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-slate-50 px-3 py-2 text-xs text-slate-700" role="group" aria-label="آمار متن نامه نمونه">
    <span>کل متن: {number(total.words)} واژه، {number(total.characters)} نویسه</span>
    {selected && <span>انتخاب‌شده: {number(selected.words)} واژه، {number(selected.characters)} نویسه</span>}
    <span>شمارش واژه تقریبی است؛ نویسه‌ها بر پایه کد یونیکد، شامل فاصله و شکست خط‌اند. تصاویر شمرده نمی‌شوند.</span>
  </div>;
}
export function LetterRichTextEditor({ onReady, items, currentId, inlineReferences, onInlineReferences, onOpenReference, cc, sender, copyEditor, senderEditor, attachmentHeader, validateRecipientHistory, applyRecipientHistory, onHistoryConflict, letterId, recipients, fallbackSalutation, initialText, initialDocument, pageLayout, onPageLayoutChange, onChange }: RichProps) {
  const [tableMenu, setTableMenu] = useState<TableMenuPosition | null>(null);
  const [recipientPromptStarted, setRecipientPromptStarted] = useState(false);
  React.useEffect(() => { if (recipients.length) setRecipientPromptStarted(false); }, [recipients.length]);
  const referenceController = useRef<InlineReferenceController | null>(null), referenceRef = useRef(inlineReferences), openRef = useRef(onOpenReference), onReferencesRef = useRef(onInlineReferences);
  referenceRef.current = inlineReferences; openRef.current = onOpenReference; onReferencesRef.current = onInlineReferences;
  const suggestionController = useRef<EditorSuggestionsController | null>(null), editorRef = useRef<Editor | null>(null), sheetRef = useRef<HTMLDivElement>(null);
  const historyCallbacks = useRef({ validateRecipientHistory, applyRecipientHistory, onHistoryConflict });
  historyCallbacks.current = { validateRecipientHistory, applyRecipientHistory, onHistoryConflict };
  const historyExtension = useRef(Extension.create({ name: 'demoRecipientHistoryGuard', addProseMirrorPlugins() { return [new Plugin({ filterTransaction(tr) {
    const steps = tr.steps.filter((step): step is DemoRecipientHistoryStep => step instanceof DemoRecipientHistoryStep);
    const refSteps = tr.steps.filter((step): step is DemoInlineReferenceStep => step instanceof DemoInlineReferenceStep);
    if ((!steps.length || historyCallbacks.current.validateRecipientHistory(steps)) && (!refSteps.length || applyDemoInlineReferenceHistory(referenceRef.current, refSteps) !== null)) return true;
    queueMicrotask(() => historyCallbacks.current.onHistoryConflict()); return false;
  } })]; } }));
  const [viewPreferences, setViewPreferencesState] = useState<LetterEditorViewPreferences>(readLetterViewPreferences);
  const setViewPreferences = (value: LetterEditorViewPreferences) => { setViewPreferencesState(value); writeLetterViewPreferences(value); };
  const openSearchRef = useRef<() => void>(() => {});
  const [pasteMode, setPasteModeState] = useState<'rich' | 'plain'>('rich');
  const pasteModeRef = useRef<'rich' | 'plain'>('rich'); const inPlainPaste = useRef(false);
  const setPasteMode = (mode: 'rich' | 'plain') => { pasteModeRef.current = mode; setPasteModeState(mode); };
  const openTableMenu = () => {
    const current = editorRef.current;
    if (!current || !isInTable(current.state)) return;
    const coords = current.view.coordsAtPos(current.state.selection.from);
    setTableMenu({ x: coords.left, y: coords.bottom });
  };
  const closeTableMenu = React.useCallback((focusEditor = false) => { setTableMenu(null); if (focusEditor) editorRef.current?.commands.focus(); }, []);
  const editor = useEditor({ extensions: [...demoLetterExtensions, historyExtension.current], content: initialDocument ?? demoLetterDocumentFromText(initialText), autofocus: false, shouldRerenderOnTransaction: true, editorProps: { dragCopies: event => { const target = event.target as Element | null; let hasImage = !!target?.closest?.('.demo-resizable-image'); editorRef.current?.state.selection.content().content.descendants(node => { if (node.type.name === 'image') hasImage = true; }); editorRef.current?.view.dragging?.slice.content.descendants(node => { if (node.type.name === 'image') hasImage = true; }); if (hasImage) return false; const mac = /Mac|iPhone|iPad|iPod/.test(navigator.platform); return mac ? event.altKey : event.ctrlKey; }, handleKeyDown: (_view, event) => { if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'h') { event.preventDefault(); openSearchRef.current(); return true; } if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && editorRef.current && isInTable(editorRef.current.state)) { event.preventDefault(); openTableMenu(); return true; } return !!editorRef.current && (!!referenceController.current?.key(editorRef.current, event) || !!suggestionController.current?.key(editorRef.current, event)); }, handleDOMEvents: { contextmenu: (view, event) => { if (!prepareDemoTableContext(view, event.target)) return false; event.preventDefault(); setTableMenu({ x: event.clientX, y: event.clientY }); return true; }, click: (view, event) => { if (!event.ctrlKey && !event.metaKey) return false; const bookmarkLink = (event.target as Element | null)?.closest?.('[data-demo-bookmark-link]'); if (bookmarkLink && goToDemoBookmarkLink(view, bookmarkLink.getAttribute('data-demo-bookmark-link'))) { event.preventDefault(); return true; } const element = (event.target as Element | null)?.closest?.('[data-demo-inline-reference]'); const ref = referenceRef.current.find(entry => entry.occurrenceId === element?.getAttribute('data-demo-inline-reference') && entry.targetId === element?.getAttribute('data-demo-target')); if (!ref || !demoInlineReferenceMatches(view.state.doc, ref)) return false; event.preventDefault(); openRef.current(ref.targetId); return true; }, compositionend: () => { window.setTimeout(() => { if (editorRef.current && !editorRef.current.isDestroyed) { suggestionController.current?.refresh(editorRef.current); referenceController.current?.refresh(editorRef.current); } }, 0); return false; } }, handlePaste: (view, event) => { if (pasteModeRef.current !== 'plain' || inPlainPaste.current) return false; const data = event.clipboardData; if (!data) return true; const text = data.getData('text/plain'); if (!text) return true; try { inPlainPaste.current = true; view.pasteText(text); } finally { inPlainPaste.current = false; } return true; }, attributes: { dir: 'rtl', role: 'textbox', 'aria-label': 'متن پیش‌نویس فرضی', 'aria-multiline': 'true', class: 'letter-rich-content min-h-[180px] outline-none focus-visible:ring-2 focus-visible:ring-sky-600' } }, onTransaction: ({ transaction }) => { const steps = transaction.steps.filter((step): step is DemoRecipientHistoryStep => step instanceof DemoRecipientHistoryStep); if (steps.length) historyCallbacks.current.applyRecipientHistory(steps); const refs = transaction.steps.filter((step): step is DemoInlineReferenceStep => step instanceof DemoInlineReferenceStep); if (refs.length) { const next = applyDemoInlineReferenceHistory(referenceRef.current, refs); if (next) { referenceRef.current = next; onReferencesRef.current(next); } } }, onSelectionUpdate: () => { suggestionController.current?.close(); referenceController.current?.close(); }, onUpdate: ({ editor: instance }) => { onChange(instance.getText({ blockSeparator: '\n' }), instance.getJSON()); suggestionController.current?.refresh(instance); referenceController.current?.refresh(instance); } });
  editorRef.current = editor;
  const readyRef = useRef(onReady); readyRef.current = onReady;
  React.useEffect(() => { if (editor && sheetRef.current) readyRef.current?.(sheetRef.current); }, [editor]);
  const paper = demoPageDimensions(pageLayout);
  const pagePadding = (mm: number) => `${mm / paper.width * 100}%`;
  return <div className="overflow-visible rounded-xl border border-slate-300 bg-white">{editor && <RichToolbar openSearchRef={openSearchRef} openTableMenu={openTableMenu} viewPreferences={viewPreferences} setViewPreferences={setViewPreferences} sender={sender} cc={cc} letterId={letterId} recipients={recipients} fallbackSalutation={fallbackSalutation} editor={editor} pageLayout={pageLayout} onPageLayoutChange={onPageLayoutChange} pasteMode={pasteMode} setPasteMode={setPasteMode} />}<div className="bg-slate-100 px-2 py-3 sm:px-4"><LetterPageRulers layout={pageLayout} onChange={onPageLayoutChange} showRulers={viewPreferences.rulers} showMargins={viewPreferences.margins} showGrid={viewPreferences.grid} showImageAlignmentGuide={viewPreferences.imageAlignmentGuide}>{margins => <div dir="rtl" ref={sheetRef} tabIndex={-1} role="region" aria-label="برگه ویرایش نامه" data-insertion-marker={viewPreferences.insertionMarker ? 'on' : 'off'} data-image-alignment-snap={viewPreferences.imageAlignmentSnap ? 'on' : 'off'} data-page-size={pageLayout.size} data-page-orientation={pageLayout.orientation} className="relative mx-auto w-full max-w-[650px] border border-slate-300 bg-white shadow-sm" style={{ aspectRatio: `${paper.width} / ${paper.height}`, paddingTop: pagePadding(margins.top), paddingRight: pagePadding(margins.right), paddingBottom: pagePadding(margins.bottom), paddingLeft: pagePadding(margins.left) }}>{attachmentHeader}{editor && !recipientPromptStarted && <button type="button" className="mb-2 block min-h-[44px] w-full bg-transparent p-0 text-right text-sm text-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700" onClick={() => {
    const doc = editor.state.doc, position = demoRecipientPromptPosition(doc, recipients, fallbackSalutation);
    const next = doc.nodeAt(position), chain = editor.chain();
    if (!next || next.type.name !== 'paragraph' || next.content.size !== 0) chain.insertContentAt(position, { type: 'paragraph' });
    chain.setTextSelection(position + 1).focus().run(); setRecipientPromptStarted(true);
  }}>برای اضافه کردن گیرندگان اینجا تایپ کنید</button>}<EditorContent editor={editor} /><EditorRecipientSuggestions controller={suggestionController} editor={editor} container={sheetRef} fallback={fallbackSalutation} canApply={validateRecipientHistory} />{senderEditor}{copyEditor}{editor && tableMenu && <EditorTableContextMenu editor={editor} position={tableMenu} close={closeTableMenu} />}</div>}</LetterPageRulers><EditorInlineReferences editor={editor} controller={referenceController} container={sheetRef} items={items} currentId={currentId} references={inlineReferences} onOpen={onOpenReference} /></div>{editor && <LetterTextStatistics editor={editor} />}</div>;
}
export function LetterRichTextView({ document, inlineReferences = [], onOpenReference, items }: { document: JSONContent; inlineReferences?: DemoInlineReference[]; onOpenReference?: (id: string) => void; items?: InboxDemoItem[] }) {
  const clickRef = useRef({ inlineReferences, onOpenReference }); clickRef.current = { inlineReferences, onOpenReference };
  const openReference = (view: import('@tiptap/pm/view').EditorView, event: MouseEvent | KeyboardEvent) => {
    const bookmark = (event.target as Element | null)?.closest?.('[data-demo-bookmark-link]');
    if (bookmark && goToDemoBookmarkLink(view, bookmark.getAttribute('data-demo-bookmark-link'))) { event.preventDefault(); return true; }
    const el = (event.target as Element | null)?.closest?.('[data-demo-inline-reference]');
    const ref = clickRef.current.inlineReferences.find(entry => entry.occurrenceId === el?.getAttribute('data-demo-inline-reference') && entry.targetId === el?.getAttribute('data-demo-target'));
    if (!ref || !demoInlineReferenceMatches(view.state.doc, ref) || !clickRef.current.onOpenReference) return false;
    event.preventDefault(); clickRef.current.onOpenReference(ref.targetId); return true;
  };
  const editor = useEditor({ extensions: demoLetterExtensions, content: document, editable: false, shouldRerenderOnTransaction: true, editorProps: { handleDOMEvents: {
    click: (view, event) => openReference(view, event),
    keydown: (view, event) => (event.key === 'Enter' || event.key === ' ') && (event.target as Element | null)?.getAttribute?.('role') === 'link' ? openReference(view, event) : false,
  }, attributes: { dir: 'rtl', class: 'letter-rich-content leading-7 text-slate-700' } } });
  React.useEffect(() => { if (editor && !editor.isDestroyed) editor.commands.setContent(document, { emitUpdate: false }); }, [editor, document]);
  React.useEffect(() => {
    if (editor && !editor.isDestroyed) { syncDemoInlineReferenceAccessibility(editor.view.dom, editor.state.doc, inlineReferences, !!onOpenReference); syncDemoBookmarkLinksInPreview(editor.view.dom, editor.state.doc); }
  }, [editor, document, inlineReferences, onOpenReference]);
  const hasPagePreview = React.useContext(LetterPagePreviewContext);
  let hasFallbackFloating = false;
  editor?.state.doc.descendants((node, _pos, parent) => { if (node.type.name === 'image' && node.attrs.demoFloatPosition != null && (!hasPagePreview || !isDemoFloatingPosition(node.attrs.demoFloatPosition) || parent?.type.name !== 'doc')) hasFallbackFloating = true; });
  return <>{hasFallbackFloating && <p role="note" className="rounded bg-amber-50 p-2 text-xs leading-6 text-amber-900">این پیش‌نمایش ساده تصویر شناور را در جریان متن نشان می‌دهد؛ برای دیدن موقعیت آزمایشی، نامه را ویرایش کنید. جای تصویر در Word به صفحه‌بندی وابسته است.</p>}<EditorContent className="mt-2" editor={editor} />{editor && inlineReferences.map(ref => {
    const valid = demoInlineReferenceMatches(editor.state.doc, ref), target = items?.find(item => item.id === ref.targetId && item.resource.kind === 'letter');
    const dateStatus = demoInlineReferenceDateStatus(editor.state.doc, ref, target ? target.registrationDate ?? null : undefined);
    if (valid && !dateStatus.textMismatch && !dateStatus.sourceChanged) return null;
    return <div key={ref.occurrenceId} role="status" className="mt-1 rounded bg-amber-50 p-2 text-xs text-amber-900">{!valid && <p>شماره متصل {ref.number} در متن تغییر کرده یا حذف شده است؛ اتصال خودکار حذف یا عوض نشده است.</p>}{valid && dateStatus.textMismatch && <p>تاریخ متن پس از شماره {ref.number} با تاریخ ثبت انتخاب‌شده مطابقت ندارد.</p>}{dateStatus.sourceChanged && <p>تاریخ ثبت نامه مرتبط با شماره {ref.number} از زمان انتخاب تغییر کرده یا دیگر معتبر نیست؛ متن خودکار تغییر نکرده است.</p>}<p>برای بازبینی نامه را ویرایش کنید.</p></div>;
  })}</>;
}
