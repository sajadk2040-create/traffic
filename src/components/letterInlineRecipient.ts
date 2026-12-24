import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { demoRecipientAddressParagraphs, type DemoRecipient } from '../sim/letterRecipientsDemo';
/** Find only a consecutive, unambiguous group of recipient paragraphs at the start. */
export function demoRecipientPromptPosition(doc: ProseMirrorNode, recipients: DemoRecipient[], fallback: string): number {
  const candidates = recipients.map(person => demoRecipientAddressParagraphs([person], fallback).map(node => node.content[0].text));
  const used = new Set<number>(); let index = 0, position = 0;
  while (index < doc.childCount) {
    const matches = candidates.flatMap((lines, candidate) => {
      if (used.has(candidate) || !lines.length || index + lines.length > doc.childCount) return [];
      const equal = lines.every((line, offset) => {
        const node = doc.child(index + offset);
        return node.type.name === 'paragraph' && node.textContent === line && node.content.content.every(child => child.isText);
      });
      return equal ? [candidate] : [];
    });
    if (matches.length !== 1) break;
    const candidate = matches[0]; used.add(candidate);
    for (let count = 0; count < candidates[candidate].length; count++) position += doc.child(index++).nodeSize;
  }
  return position;
}

/** Insert editable paragraphs at a document position, without replacing selected text. */
export function insertDemoInlineRecipient(tr: Transaction, recipient: DemoRecipient, fallback: string, position = 0): Transaction {
  const nodes = demoRecipientAddressParagraphs([recipient], fallback).map(node => tr.doc.type.schema.nodeFromJSON(node));
  if (!Number.isInteger(position) || position < 0 || position > tr.doc.content.size) throw new RangeError('Invalid insertion position');
  return closeHistory(tr).insert(position, Fragment.fromArray(nodes));
}

/** Replace only the explicitly selected query paragraph and create the next line. */
export function replaceDemoRecipientQuery(tr: Transaction, from: number, to: number, expected: string, recipient: DemoRecipient, fallback: string): Transaction {
  const node = tr.doc.nodeAt(from);
  if (!node || node.type.name !== 'paragraph' || from + node.nodeSize !== to || node.textContent !== expected || !expected.trim()) throw new RangeError('Recipient query changed');
  const nodes = demoRecipientAddressParagraphs([recipient], fallback).map(entry => tr.doc.type.schema.nodeFromJSON(entry));
  if (!nodes.length) throw new RangeError('Empty recipient');
  const blank = tr.doc.type.schema.nodes.paragraph.create();
  closeHistory(tr).replaceWith(from, to, Fragment.fromArray([...nodes, blank]));
  const cursor = from + nodes.reduce((sum, entry) => sum + entry.nodeSize, 0) + 1;
  return tr.setSelection(TextSelection.create(tr.doc, cursor));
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
