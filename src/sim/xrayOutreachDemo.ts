import type { CoverageRow } from './xrayCoverage';

/** Local synthetic workflow, not an access control, dispatch or persisted case system. */
export type OutreachResult = 'informed' | 'not_reached' | 'follow_up';
export interface DemoOutreach { id: string; regionId: string; kind: 'campaign' | 'visit'; propertyId?: string; status: 'planned' | OutreachResult }
export function addDemoCampaign(items: DemoOutreach[], id: string, regionId: string, validRegionIds: string[]): DemoOutreach[] {
  if (!id || items.some(i => i.id === id) || !validRegionIds.includes(regionId)) throw new Error('invalid_campaign');
  return [...items, { id, regionId, kind: 'campaign', status: 'planned' }];
}
export function addDemoVisit(items: DemoOutreach[], id: string, row: CoverageRow): DemoOutreach[] {
  if (!id || !row.id || !row.regionId || items.some(i => i.id === id)) throw new Error('invalid_visit');
  if (row.status !== 'not_submitted' && row.reviewStatus !== 'needs_correction') throw new Error('not_eligible');
  if (items.some(i => i.kind === 'visit' && i.propertyId === row.id && (i.status === 'planned' || i.status === 'follow_up'))) throw new Error('active_visit');
  return [...items, { id, regionId: row.regionId, kind: 'visit', propertyId: row.id, status: 'planned' }];
}
export function recordDemoOutreachResult(items: DemoOutreach[], id: string, result: OutreachResult): DemoOutreach[] {
  if (!['informed', 'not_reached', 'follow_up'].includes(result)) throw new Error('invalid_result');
  const target = items.find(i => i.id === id);
  if (!target || (target.status !== 'planned' && target.status !== 'follow_up')) throw new Error('invalid_transition');
  return items.map(i => i.id === id ? { ...i, status: result } : i);
}
