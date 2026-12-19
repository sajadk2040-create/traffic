/** Standalone in-memory illustration. Actor selection is not authentication or authorization. */
export type DemoUnit = 'region' | 'planning';
export type CollaborationDraft = {
  sections: Record<DemoUnit, { title: string; stages: { id: number; name: string }[]; ready: boolean }>;
  boundary: string;
  proposal: { text: string; approvals: DemoUnit[] } | null;
  nextId: number;
  events: string[];
};
export function newCollaborationDemo(): CollaborationDraft {
  return { sections: { region: { title: 'منطقه ۸ فرضی', stages: [{ id: 1, name: 'ثبت درخواست' }, { id: 2, name: 'بررسی منطقه' }], ready: false }, planning: { title: 'معاونت برنامه‌ریزی فرضی', stages: [{ id: 3, name: 'بررسی برنامه و بودجه' }, { id: 4, name: 'تأیید معاون' }], ready: false } }, boundary: 'ارسال درخواست برای بررسی', proposal: null, nextId: 5, events: [] };
}
function event(d: CollaborationDraft, text: string) { return [...d.events, text].slice(-20); }
export function addCollaborationStage(d: CollaborationDraft, actor: DemoUnit, owner: DemoUnit, text: string): CollaborationDraft {
  const name = text.trim(); if (actor !== owner || !name || name.length > 70 || d.sections[owner].stages.length >= 8) return d;
  return { ...d, nextId: d.nextId + 1, sections: { ...d.sections, [owner]: { ...d.sections[owner], ready: false, stages: [...d.sections[owner].stages, { id: d.nextId, name }] } }, events: event(d, `${d.sections[actor].title}: مرحله «${name}» اضافه شد؛ آمادگی این بخش لغو شد.`) };
}
export function renameCollaborationStage(d: CollaborationDraft, actor: DemoUnit, owner: DemoUnit, id: number, text: string): CollaborationDraft {
  const name = text.trim(), old = d.sections[owner].stages.find(s => s.id === id);
  if (actor !== owner || !old || !name || name.length > 70 || name === old.name) return d;
  return { ...d, sections: { ...d.sections, [owner]: { ...d.sections[owner], ready: false, stages: d.sections[owner].stages.map(s => s.id === id ? { ...s, name } : s) } }, events: event(d, `${d.sections[actor].title}: عنوان مرحله تغییر کرد؛ آمادگی این بخش لغو شد.`) };
}
export function removeCollaborationStage(d: CollaborationDraft, actor: DemoUnit, owner: DemoUnit, id: number): CollaborationDraft {
  const stage = d.sections[owner].stages.find(s => s.id === id); if (actor !== owner || !stage) return d;
  return { ...d, sections: { ...d.sections, [owner]: { ...d.sections[owner], ready: false, stages: d.sections[owner].stages.filter(s => s.id !== id) } }, events: event(d, `${d.sections[actor].title}: مرحله «${stage.name}» حذف شد؛ آمادگی این بخش لغو شد.`) };
}
export function markCollaborationReady(d: CollaborationDraft, actor: DemoUnit): CollaborationDraft {
  if (d.proposal || !d.sections[actor].stages.length || d.sections[actor].ready) return d;
  return { ...d, sections: { ...d.sections, [actor]: { ...d.sections[actor], ready: true } }, events: event(d, `${d.sections[actor].title}: بخش آماده بررسی اعلام شد.`) };
}
export function proposeDemoBoundary(d: CollaborationDraft, actor: DemoUnit, text: string): CollaborationDraft {
  const value = text.trim(); if (d.proposal || !value || value.length > 100 || value === d.boundary) return d;
  return { ...d, proposal: { text: value, approvals: [actor] }, events: event(d, `${d.sections[actor].title}: تغییر عنوان ارتباط پیشنهاد شد؛ در انتظار واحد دیگر.`) };
}
export function approveDemoBoundary(d: CollaborationDraft, actor: DemoUnit): CollaborationDraft {
  if (!d.proposal || d.proposal.approvals.includes(actor)) return d;
  return { ...d, boundary: d.proposal.text, proposal: null, sections: { region: { ...d.sections.region, ready: false }, planning: { ...d.sections.planning, ready: false } }, events: event(d, `${d.sections[actor].title}: تغییر ارتباط تأیید و اعمال شد؛ آمادگی هر دو بخش لغو شد.`) };
}
export function rejectDemoBoundary(d: CollaborationDraft, actor: DemoUnit): CollaborationDraft {
  if (!d.proposal) return d;
  return { ...d, proposal: null, events: event(d, `${d.sections[actor].title}: پیشنهاد ارتباط لغو شد؛ ارتباط قبلی حفظ شد.`) };
}
