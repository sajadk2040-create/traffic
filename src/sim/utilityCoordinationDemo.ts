/** Synthetic linear-reference illustration only. Not GIS, clearance, engineering or an access-control boundary. */
export type DemoUtilityKind = 'water' | 'sewer' | 'stormwater' | 'gas' | 'electricity' | 'telecom';
export interface DemoUtilityAsset { id: string; label: string; agency: string; corridor: string; kind: DemoUtilityKind; startM: number; endM: number; uncertaintyM: number; verified: boolean }
export interface DemoWorkArea { corridor: string; startM: number; endM: number }
export const DEMO_UTILITY_ASSETS: DemoUtilityAsset[] = [
  { id: 'u1', label: 'خط آب فرضی', agency: 'آب نمونه', corridor: 'demo-road', kind: 'water', startM: 5, endM: 35, uncertaintyM: 4, verified: false },
  { id: 'u2', label: 'خط گاز فرضی', agency: 'گاز نمونه', corridor: 'demo-road', kind: 'gas', startM: 45, endM: 75, uncertaintyM: 8, verified: false },
  { id: 'u3', label: 'کابل برق فرضی', agency: 'برق نمونه', corridor: 'demo-road', kind: 'electricity', startM: 60, endM: 90, uncertaintyM: 5, verified: false },
  { id: 'u4', label: 'آبروی سطحی فرضی', agency: 'امور شهر نمونه', corridor: 'demo-road', kind: 'stormwater', startM: 18, endM: 55, uncertaintyM: 6, verified: false },
  { id: 'u5', label: 'فیبر فرضی', agency: 'مخابرات نمونه', corridor: 'demo-road', kind: 'telecom', startM: 20, endM: 85, uncertaintyM: 3, verified: false },
  { id: 'u6', label: 'شبکه فاضلاب فرضی', agency: 'فاضلاب نمونه', corridor: 'demo-road', kind: 'sewer', startM: 80, endM: 100, uncertaintyM: 5, verified: false },
];
/** Overlap of 1D intervals and supplied uncertainty; never implies an all-clear. */
export function findDemoUtilityConflicts(work: DemoWorkArea, assets: DemoUtilityAsset[]): DemoUtilityAsset[] {
  if (!work.corridor || ![work.startM, work.endM].every(Number.isFinite) || work.startM < 0 || work.startM > work.endM) throw new Error('invalid_work_area');
  return assets.filter(asset => {
    if (!asset.corridor || ![asset.startM, asset.endM, asset.uncertaintyM].every(Number.isFinite) || asset.startM < 0 || asset.startM > asset.endM || asset.uncertaintyM < 0) throw new Error('invalid_asset');
    return asset.corridor === work.corridor && asset.startM - asset.uncertaintyM <= work.endM && asset.endM + asset.uncertaintyM >= work.startM;
  });
}
export type DemoAccessKind = 'surface_inlet' | 'storm_inspection' | 'sewer_manhole';
export const DEMO_ACCESS_POINTS: { id: string; kind: DemoAccessKind; label: string; locationM: number; state: 'unknown' | 'blocked' | 'reported_clear' }[] = [
  { id: 'd1', kind: 'surface_inlet', label: 'آبگیر فرضی', locationM: 24, state: 'blocked' },
  { id: 'd2', kind: 'storm_inspection', label: 'دریچه بازدید آب سطحی فرضی', locationM: 38, state: 'unknown' },
  { id: 'd3', kind: 'sewer_manhole', label: 'منهول فاضلاب فرضی', locationM: 84, state: 'reported_clear' },
];
