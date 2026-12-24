/** Temporary marks on the schematic preview only; not an official document or referral. */
export type DemoCaseNote = { id: number; text: string; x: number; y: number };
export type DemoCaseNotes = { notes: DemoCaseNote[]; text: string; point: { x: number; y: number } | null; editingId: number | null; placing: boolean };
export const emptyDemoCaseNotes = (): DemoCaseNotes => ({ notes: [], text: '', point: null, editingId: null, placing: false });
export const demoCaseNotesDirty = (state: DemoCaseNotes) => state.notes.length > 0 || !!state.text.trim();
