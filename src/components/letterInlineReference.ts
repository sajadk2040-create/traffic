import { Mark } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { Step, StepMap, StepResult, type Mappable } from '@tiptap/pm/transform';
import type { Node as PMNode } from '@tiptap/pm/model';
import { normalizeDemoReferenceText } from '../sim/letterReferencesDemo';
import type { DemoInlineReference } from '../sim/letterInlineReferenceDemo';

/** Serialized in document JSON, but never trusted from pasted HTML or a URL. */
export const DemoInlineReferenceMark = Mark.create({
  name: 'demoInlineReference', inclusive: false,
  addAttributes() { return { occurrenceId: { default: null }, targetId: { default: null } }; },
  parseHTML() { return []; },
  renderHTML({ HTMLAttributes }) { return ['span', { 'data-demo-inline-reference': HTMLAttributes.occurrenceId, 'data-demo-target': HTMLAttributes.targetId, class: 'demo-inline-reference', title: 'نامه مرتبط فرضی؛ در ویرایش با Ctrl و کلیک باز کنید' }, 0]; },
});
export class DemoInlineReferenceStep extends Step {
  constructor(readonly reference: DemoInlineReference, readonly action: 'add' | 'remove') { super(); }
  apply(doc: PMNode) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new DemoInlineReferenceStep(this.reference, this.action === 'add' ? 'remove' : 'add'); }
  map(_mapping: Mappable) { return this; }
  toJSON() { return { stepType: 'demoInlineReference', reference: this.reference, action: this.action }; }
  static fromJSON(_schema: unknown, json: { reference: DemoInlineReference; action: 'add' | 'remove' }) {
    if (!json.reference || !['add', 'remove'].includes(json.action)) throw new RangeError('Invalid reference history step');
    return new DemoInlineReferenceStep(json.reference, json.action);
  }
}
Step.jsonID('demoInlineReference', DemoInlineReferenceStep);
export function applyDemoInlineReferenceHistory(current: DemoInlineReference[], steps: DemoInlineReferenceStep[]): DemoInlineReference[] | null {
  let next = current;
  for (const step of steps) {
    if (step.action === 'add') { if (next.length >= 100 || next.some(ref => ref.occurrenceId === step.reference.occurrenceId)) return null; next = [...next, step.reference]; }
    else { const found = next.find(ref => ref.occurrenceId === step.reference.occurrenceId); if (!found || found !== step.reference) return null; next = next.filter(ref => ref !== found); }
  }
  return next;
}
export function insertDemoInlineReference(tr: Transaction, from: number, to: number, query: string, reference: DemoInlineReference): Transaction {
  if (from >= to || tr.doc.textBetween(from, to, '', '') !== query || tr.doc.rangeHasMark(from, to, tr.doc.type.schema.marks.demoInlineReference)) throw new RangeError('Reference query changed');
  const mark = tr.doc.type.schema.marks.demoInlineReference.create({ occurrenceId: reference.occurrenceId, targetId: reference.targetId });
  closeHistory(tr).insertText(reference.number, from, to).addMark(from, from + reference.number.length, mark).step(new DemoInlineReferenceStep(reference, 'add'));
  tr.setStoredMarks(null); return tr.setSelection(TextSelection.create(tr.doc, from + reference.number.length));
}
export function demoInlineReferenceRanges(doc: PMNode, reference: DemoInlineReference): { from: number; to: number; text: string }[] {
  const ranges: { from: number; to: number; text: string }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    if (!node.marks.some(mark => mark.type.name === 'demoInlineReference' && mark.attrs.occurrenceId === reference.occurrenceId && mark.attrs.targetId === reference.targetId)) return;
    const previous = ranges[ranges.length - 1];
    if (previous && previous.to === pos) { previous.to += node.nodeSize; previous.text += node.text ?? ''; }
    else ranges.push({ from: pos, to: pos + node.nodeSize, text: node.text ?? '' });
  });
  return ranges;
}
export function demoInlineReferenceMatches(doc: PMNode, reference: DemoInlineReference): boolean {
  const ranges = demoInlineReferenceRanges(doc, reference);
  return ranges.length === 1 && normalizeDemoReferenceText(ranges[0].text) === normalizeDemoReferenceText(reference.number);
}
export function detachDemoInlineReference(tr: Transaction, reference: DemoInlineReference): Transaction {
  const type = tr.doc.type.schema.marks.demoInlineReference;
  closeHistory(tr);
  for (const range of demoInlineReferenceRanges(tr.doc, reference)) tr.removeMark(range.from, range.to, type);
  return tr.step(new DemoInlineReferenceStep(reference, 'remove'));
}

/** Read-only DOM accessibility only. No URLs, auth claims, or document changes. */
export function syncDemoInlineReferenceAccessibility(root: HTMLElement, doc: PMNode, references: DemoInlineReference[], canOpen: boolean): void {
  const focused = new Set<string>();
  root.querySelectorAll<HTMLElement>('[data-demo-inline-reference]').forEach(element => {
    const ref = references.find(entry => entry.occurrenceId === element.getAttribute('data-demo-inline-reference') && entry.targetId === element.getAttribute('data-demo-target'));
    const valid = !!ref && canOpen && demoInlineReferenceMatches(doc, ref);
    element.classList.toggle('demo-inline-reference-invalid', !valid);
    element.removeAttribute('role'); element.removeAttribute('tabindex'); element.removeAttribute('aria-label');
    if (valid && ref) {
      element.title = 'باز کردن نامه مرتبط فرضی';
      // One keyboard stop per occurrence, even when formatting splits the mark.
      if (!focused.has(ref.occurrenceId)) {
        focused.add(ref.occurrenceId); element.setAttribute('role', 'link'); element.tabIndex = 0;
        element.setAttribute('aria-label', `باز کردن نامه مرتبط فرضی، شماره ${ref.number}`);
      }
    } else element.title = 'اتصال نامعتبر یا تغییرکرده؛ برای بازبینی نامه را ویرایش کنید';
  });
}

/** Explicitly reattach one orphaned/changed occurrence to the user's selected
 * matching number. The target ID is unchanged; other references are never
 * overwritten. A single transaction makes the text mark change undoable. */
export function reattachDemoInlineReference(tr: Transaction, reference: DemoInlineReference): Transaction {
  const { selection, doc } = tr;
  if (selection.empty || !selection.$from.sameParent(selection.$to) || !selection.$from.parent.isTextblock) throw new RangeError('Select one number');
  const { from, to } = selection;
  const selected = doc.textBetween(from, to, '\ufffc', '\ufffc');
  if (normalizeDemoReferenceText(selected) !== normalizeDemoReferenceText(reference.number)) throw new RangeError('Selected number differs');
  let conflict = false;
  doc.nodesBetween(from, to, node => {
    if (!node.isText) return;
    if (node.marks.some(mark => mark.type.name === 'demoInlineReference' && (mark.attrs.occurrenceId !== reference.occurrenceId || mark.attrs.targetId !== reference.targetId))) conflict = true;
  });
  if (conflict) throw new RangeError('Number already linked');
  const type = doc.type.schema.marks.demoInlineReference;
  closeHistory(tr);
  for (const range of demoInlineReferenceRanges(tr.doc, reference)) tr.removeMark(range.from, range.to, type);
  return tr.addMark(from, to, type.create({ occurrenceId: reference.occurrenceId, targetId: reference.targetId }));
}
