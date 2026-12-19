/** A synthetic geometry demonstration, not cadastral data or an authorization mechanism. */
export interface AreaPoint { x: number; y: number }
export interface DemoBuilding extends AreaPoint { id: string; label: string }
export interface AreaBuilding extends DemoBuilding { distanceM: number; locationStatus: 'candidate' | 'adjacent' | 'confirmed' }
export function selectDemoAreaBuildings(buildings: DemoBuilding[], point: AreaPoint, radiusM: number, uncertaintyM: number, confirmedId: string | null): AreaBuilding[] {
  if (![point.x, point.y, radiusM, uncertaintyM].every(Number.isFinite) || radiusM < 0 || uncertaintyM < 0 || uncertaintyM > radiusM) return [];
  return buildings.filter(b => b.id && Number.isFinite(b.x) && Number.isFinite(b.y)).map(b => {
    const distanceM = Math.hypot(b.x - point.x, b.y - point.y);
    return { ...b, distanceM, locationStatus: b.id === confirmedId ? 'confirmed' as const : distanceM <= uncertaintyM && !confirmedId ? 'candidate' as const : 'adjacent' as const };
  }).filter(b => b.distanceM <= radiusM).sort((a, b) => a.distanceM - b.distanceM || a.id.localeCompare(b.id));
}
export const DEMO_AREA_BUILDINGS: DemoBuilding[] = [
  { id: 'a', label: 'ساختمان نمونه الف', x: 40, y: 47 },
  { id: 'b', label: 'ساختمان نمونه ب', x: 54, y: 44 },
  { id: 'c', label: 'ساختمان نمونه پ', x: 64, y: 60 },
  { id: 'd', label: 'ساختمان نمونه ت', x: 28, y: 66 },
  { id: 'e', label: 'ساختمان نمونه ث', x: 77, y: 27 },
];
