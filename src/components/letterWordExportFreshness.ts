import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { demoPageLayoutKey } from '../sim/letterPageLayoutDemo';

/** Immutable ProseMirror document identity plus normalized layout, not signature verification. */
export function demoWordSnapshotCurrent(snapshot: { doc: ProseMirrorNode; layoutKey: string }, doc: ProseMirrorNode, layout: unknown): boolean {
  return snapshot.doc === doc && snapshot.layoutKey === demoPageLayoutKey(layout);
}
