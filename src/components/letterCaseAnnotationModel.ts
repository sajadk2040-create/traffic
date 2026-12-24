/** Temporary marks on the schematic preview only; not an official document or referral. */
export const DEMO_CASE_ACTIONS = ['اطلاع', 'اقدام', 'اطلاع و اقدام', 'بررسی و اعلام نظر'] as const;
export type DemoCaseAction = (typeof DEMO_CASE_ACTIONS)[number];
export type DemoCaseReferral = { contactId: string; action: DemoCaseAction };
export type DemoCaseNote = { id: number; text: string; x: number; y: number; referral?: DemoCaseReferral };
export type DemoInkPoint = { x: number; y: number };
export type DemoInkStroke = { id: number; points: DemoInkPoint[] };
export type DemoCaseNotes = { notes: DemoCaseNote[]; strokes: DemoInkStroke[]; text: string; point: DemoInkPoint | null; editingId: number | null; placing: boolean; targetId: string; action: DemoCaseAction | '' };
export const emptyDemoCaseNotes = (): DemoCaseNotes => ({ notes: [], strokes: [], text: '', point: null, editingId: null, placing: false, targetId: '', action: '' });
export const demoCaseNotesDirty = (state: DemoCaseNotes) => state.notes.length > 0 || state.strokes.length > 0 || !!state.text.trim() || !!state.targetId || !!state.action;
/** True if the in-progress form differs from the last saved local note. */
export function demoCaseFormChanged(state: DemoCaseNotes): boolean {
  if (state.editingId === null) return !!state.text.trim() || !!state.targetId || !!state.action;
  const note = state.notes.find(entry => entry.id === state.editingId);
  return !note || state.text !== note.text || !state.point || state.point.x !== note.x || state.point.y !== note.y || state.targetId !== (note.referral?.contactId ?? '') || state.action !== (note.referral?.action ?? '');
}
