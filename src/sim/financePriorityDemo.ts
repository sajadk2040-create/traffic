/** Illustrative, manually supplied dates and decisions only; never a payment authorization. */
export type DemoDueStatus = 'unknown' | 'overdue' | 'today' | 'future';
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function demoDueStatus(due: string, assessment: string): DemoDueStatus {
  if (!isCalendarDate(due) || !isCalendarDate(assessment)) return 'unknown';
  return due < assessment ? 'overdue' : due === assessment ? 'today' : 'future';
}
export type DemoPriority = 'first' | 'normal' | 'hold';
export type DemoDispute = 'unknown' | 'reported' | 'not_reported';
export interface DemoPriorityNote { due: string; assessment: string; dispute: DemoDispute; priority: DemoPriority; reason: string }
export function validateDemoPriority(note: DemoPriorityNote): boolean {
  return isCalendarDate(note.assessment) && (!note.due || isCalendarDate(note.due)) &&
    ['unknown', 'reported', 'not_reported'].includes(note.dispute) && ['first', 'normal', 'hold'].includes(note.priority) &&
    note.reason.trim().length > 0 && note.reason.trim().length <= 200;
}
