import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import { demoRecipientAddressParagraphs, type DemoRecipient } from '../sim/letterRecipientsDemo';
/** Insert editable text at the document start as one undoable transaction. */
export function insertDemoInlineRecipient(tr: Transaction, recipient: DemoRecipient, fallback: string): Transaction {
  const nodes = demoRecipientAddressParagraphs([recipient], fallback).map(node => tr.doc.type.schema.nodeFromJSON(node));
  return closeHistory(tr).insert(0, Fragment.fromArray(nodes));
}
