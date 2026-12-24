/** Temporary marks on the schematic preview only; not an official document or referral. */
export type DemoCaseNote = { id: number; text: string; x: number; y: number };
export type DemoInkPoint = { x: number; y: number };
export type DemoInkStroke = { id: number; points: DemoInkPoint[] };
export type DemoCaseNotes = { notes: DemoCaseNote[]; strokes: DemoInkStroke[]; text: string; point: DemoInkPoint | null; editingId: number | null; placing: boolean };
export const emptyDemoCaseNotes = (): DemoCaseNotes => ({ notes: [], strokes: [], text: '', point: null, editingId: null, placing: false });
export const demoCaseNotesDirty = (state: DemoCaseNotes) => state.notes.length > 0 || state.strokes.length > 0 || !!state.text.trim();
