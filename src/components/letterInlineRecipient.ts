import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import { demoRecipientAddressParagraphs, type DemoRecipient } from '../sim/letterRecipientsDemo';
/** Insert editable paragraphs at a document position, without replacing selected text. */
export function insertDemoInlineRecipient(tr: Transaction, recipient: DemoRecipient, fallback: string, position = 0): Transaction {
  const nodes = demoRecipientAddressParagraphs([recipient], fallback).map(node => tr.doc.type.schema.nodeFromJSON(node));
  if (!Number.isInteger(position) || position < 0 || position > tr.doc.content.size) throw new RangeError('Invalid insertion position');
  return closeHistory(tr).insert(position, Fragment.fromArray(nodes));
}

// A no-document-change step travels with the text insertion through ProseMirror
// history. The UI can inspect its direction before accepting a history action.
// It is intentionally session-only and is never serialized into the letter.
import { Step, StepMap, StepResult, type Mappable } from '@tiptap/pm/transform';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

export class DemoRecipientHistoryStep extends Step {
  constructor(readonly recipient: DemoRecipient, readonly action: 'add' | 'remove') { super(); }
  apply(doc: ProseMirrorNode): StepResult { return StepResult.ok(doc); }
  getMap(): StepMap { return StepMap.empty; }
  invert(): Step { return new DemoRecipientHistoryStep(this.recipient, this.action === 'add' ? 'remove' : 'add'); }
  map(_mapping: Mappable): Step { return this; }
  toJSON() { return { stepType: 'demoRecipientHistory', recipient: this.recipient, action: this.action }; }
  static fromJSON(_schema: unknown, json: { recipient: DemoRecipient; action: 'add' | 'remove' }): DemoRecipientHistoryStep {
    if (!json.recipient || !['add', 'remove'].includes(json.action)) throw new RangeError('Invalid recipient history step');
    return new DemoRecipientHistoryStep(json.recipient, json.action);
  }
}
Step.jsonID('demoRecipientHistory', DemoRecipientHistoryStep);

/** Reject ambiguous history rather than deleting a changed or newly re-added recipient. */
export function applyDemoRecipientHistory(current: DemoRecipient[], steps: DemoRecipientHistoryStep[], canAdd: (person: DemoRecipient, current: DemoRecipient[]) => boolean): DemoRecipient[] | null {
  let next = current;
  for (const step of steps) {
    if (step.action === 'add') {
      if (!canAdd(step.recipient, next)) return null;
      next = [...next, step.recipient];
    } else {
      const found = next.find(item => item.key === step.recipient.key);
      if (found !== step.recipient) return null;
      next = next.filter(item => item !== found);
    }
  }
  return next;
}
