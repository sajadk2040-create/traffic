import type { Editor } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import { demoDocumentOutline } from './letterOutlineModel';

const MAX_TITLE_LENGTH = 1000;
type ContentsItem = { level: 1 | 2 | 3; text: string };
type ContentsPlan = { ok: true; items: ContentsItem[]; from: number; to: number } | { ok: false; reason: string };

/** Snapshot plain heading text; never replace selected text or overwrite an existing block. */
export function planDemoTableOfContents(state: EditorState): ContentsPlan {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty || selection.$from.depth !== 1 || selection.$from.parent.type.name !== 'paragraph' || selection.$from.parent.content.size !== 0) {
    return { ok: false, reason: 'مکان‌نما را در یک بند خالی در بدنهٔ اصلی نامه قرار دهید؛ انتخاب متن، جدول و فهرست پشتیبانی نمی‌شوند.' };
  }
  const outline = demoDocumentOutline(state.doc);
  if (outline.truncated) return { ok: false, reason: 'بیش از ۵۰۰ عنوان وجود دارد؛ برای جلوگیری از فهرست ناقص، درج انجام نمی‌شود.' };
  const items: ContentsItem[] = [];
  for (const entry of outline.entries) {
    const text = entry.node.textBetween(0, entry.node.content.size, ' ', child => child.type.name === 'hardBreak' ? ' ' : '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (Array.from(text).length > MAX_TITLE_LENGTH) return { ok: false, reason: 'یکی از عنوان‌ها بیش از ۱۰۰۰ نویسه است؛ برای جلوگیری از کوتاه‌شدن، ابتدا آن را اصلاح کنید.' };
    items.push({ level: entry.level, text });
  }
  if (!items.length) return { ok: false, reason: 'ابتدا دست‌کم یک عنوان متنی با سبک عنوان ۱ تا ۳ بسازید.' };
  return { ok: true, items, from: selection.$from.before(), to: selection.$from.after() };
}

/** Insert editable text in a single isolated history event; this is not a Word TOC field. */
export function insertDemoTableOfContents(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const state = editor.state, plan = planDemoTableOfContents(state);
  if (!plan.ok) return false;
  const paragraph = state.schema.nodes.paragraph, bold = state.schema.marks.bold;
  if (!paragraph || !bold) return false;
  const blocks = [paragraph.create(null, state.schema.text('فهرست مطالب', [bold.create()])), ...plan.items.map(item => paragraph.create(null, state.schema.text(`سطح ${new Intl.NumberFormat('fa-IR').format(item.level)} — ${item.text}`)))];
  const content = Fragment.fromArray(blocks);
  editor.view.dispatch(closeHistory(state.tr));
  const tr = editor.state.tr.replaceWith(plan.from, plan.to, content);
  tr.setSelection(TextSelection.create(tr.doc, plan.from + content.size - 1)).scrollIntoView();
  editor.view.dispatch(tr);
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.view.focus();
  return true;
}
