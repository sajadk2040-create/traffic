/** Illustrative only: no verified identity, membership, authorization, publication or data sharing. */
export type TemplateDemoCreator = 'region8' | 'central';
export type TemplateDemoScope = 'owner' | 'selected' | 'all';
export const fictionalRegions = [
  { id: 'region8', name: 'منطقه ۸ فرضی' },
  { id: 'region1', name: 'منطقه ۱ فرضی' },
  { id: 'region2', name: 'منطقه ۲ فرضی' },
] as const;
export type TemplateScopeInput = { creator: TemplateDemoCreator; scope: TemplateDemoScope; selected: string[] };
/** This computes only illustrative targets, not an access decision. */
export function previewTemplateScope(input: TemplateScopeInput): { targets: string[]; error: string | null } {
  const valid = new Set<string>(fictionalRegions.map(r => r.id));
  if (input.scope === 'owner') return input.creator === 'region8' ? { targets: ['region8'], error: null } : { targets: [], error: 'الگوی مرکزی مالک منطقه‌ای فرضی ندارد؛ مناطق انتخابی یا همه را برگزینید.' };
  if (input.scope === 'all') return { targets: fictionalRegions.map(r => r.id), error: null };
  const targets = fictionalRegions.filter(r => input.selected.includes(r.id) && valid.has(r.id)).map(r => r.id);
  return targets.length ? { targets, error: null } : { targets: [], error: 'حداقل یک منطقه فرضی انتخاب کنید.' };
}
