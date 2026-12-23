/** Local UI preferences only; never part of the letter document or its Word export. */
export type LetterEditorViewPreferences = { rulers: boolean; margins: boolean; grid: boolean; insertionMarker: boolean; imageAlignmentGuide: boolean; imageAlignmentSnap: boolean };
export const LETTER_VIEW_PREFERENCES_KEY = 'letter-editor-view-preferences-v1';
export const DEFAULT_LETTER_VIEW_PREFERENCES: LetterEditorViewPreferences = { rulers: false, margins: false, grid: false, insertionMarker: true, imageAlignmentGuide: true, imageAlignmentSnap: false };
export function parseLetterViewPreferences(value: unknown): LetterEditorViewPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_LETTER_VIEW_PREFERENCES };
  const options = value as Record<string, unknown>;
  return {
    rulers: typeof options.rulers === 'boolean' ? options.rulers : DEFAULT_LETTER_VIEW_PREFERENCES.rulers,
    imageAlignmentSnap: typeof options.imageAlignmentSnap === 'boolean' ? options.imageAlignmentSnap : DEFAULT_LETTER_VIEW_PREFERENCES.imageAlignmentSnap,
    imageAlignmentGuide: typeof options.imageAlignmentGuide === 'boolean' ? options.imageAlignmentGuide : DEFAULT_LETTER_VIEW_PREFERENCES.imageAlignmentGuide,
    insertionMarker: typeof options.insertionMarker === 'boolean' ? options.insertionMarker : DEFAULT_LETTER_VIEW_PREFERENCES.insertionMarker,
    grid: typeof options.grid === 'boolean' ? options.grid : DEFAULT_LETTER_VIEW_PREFERENCES.grid,
    margins: typeof options.margins === 'boolean' ? options.margins : DEFAULT_LETTER_VIEW_PREFERENCES.margins,
  };
}
export function readLetterViewPreferences(): LetterEditorViewPreferences {
  try { return parseLetterViewPreferences(JSON.parse(localStorage.getItem(LETTER_VIEW_PREFERENCES_KEY) ?? 'null')); }
  catch { return { ...DEFAULT_LETTER_VIEW_PREFERENCES }; }
}
export function writeLetterViewPreferences(value: LetterEditorViewPreferences): void {
  try { localStorage.setItem(LETTER_VIEW_PREFERENCES_KEY, JSON.stringify(parseLetterViewPreferences(value))); } catch { /* Private mode: use current-session state. */ }
}
