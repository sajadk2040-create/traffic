// A schematic draft, not a verified survey or an emergency navigation source.
export const XRAY_GRID_M = 0.25;
export type XrayKind = 'wall' | 'window' | 'door' | 'stairs' | 'hydrant' | 'gasMeter' | 'powerMeter' | 'waterValve' | 'gasLine' | 'waterLine' | 'powerLine' | 'exit' | 'aed';
export type XrayLayer = 'structure' | 'gas' | 'water' | 'power' | 'emergency';
export interface XrayItem { id: string; kind: XrayKind; x: number; y: number; width: number; height: number; rotation: number }
export interface XrayFloor { id: string; name: string; items: XrayItem[] }
export const XRAY_SYMBOLS: Record<XrayKind, {label: string; layer: XrayLayer; width: number; height: number; color: string}> = {
  wall: {label: 'دیوار', layer: 'structure', width: 3, height: 0.25, color: '#334155'},
  window: {label: 'پنجره', layer: 'structure', width: 1.5, height: 0.25, color: '#38bdf8'},
  door: {label: 'در', layer: 'structure', width: 1, height: 0.25, color: '#a16207'},
  stairs: {label: 'راه‌پله', layer: 'structure', width: 2, height: 3, color: '#64748b'},
  hydrant: {label: 'شیر هیدرانت', layer: 'water', width: 0.5, height: 0.5, color: '#0284c7'},
  gasMeter: {label: 'کنتور گاز', layer: 'gas', width: 0.5, height: 0.5, color: '#ea580c'},
  powerMeter: {label: 'کنتور برق', layer: 'power', width: 0.5, height: 0.5, color: '#ca8a04'},
  waterValve: {label: 'شیر قطع آب', layer: 'water', width: 0.5, height: 0.5, color: '#0284c7'},
  gasLine: {label: 'خط گاز', layer: 'gas', width: 3, height: 0.25, color: '#ea580c'},
  waterLine: {label: 'خط آب', layer: 'water', width: 3, height: 0.25, color: '#0284c7'},
  powerLine: {label: 'خط برق', layer: 'power', width: 3, height: 0.25, color: '#ca8a04'},
  exit: {label: 'خروج اضطراری', layer: 'emergency', width: 1, height: 0.5, color: '#16a34a'},
  aed: {label: 'AED', layer: 'emergency', width: 0.5, height: 0.5, color: '#9333ea'},
};
export function snapXray(value: number): number { return Math.round(value / XRAY_GRID_M) * XRAY_GRID_M; }
export function makeXrayItem(kind: XrayKind, x: number, y: number, id: string): XrayItem {
  const symbol = XRAY_SYMBOLS[kind];
  if (!symbol || !Number.isFinite(x) || !Number.isFinite(y) || !id) throw new Error('Invalid item');
  return { id, kind, x: snapXray(x), y: snapXray(y), width: symbol.width, height: symbol.height, rotation: 0 };
}
export function validXrayItem(item: XrayItem): boolean {
  return Object.prototype.hasOwnProperty.call(XRAY_SYMBOLS, item.kind) && [item.x, item.y, item.width, item.height, item.rotation].every(Number.isFinite) && item.x >= 0 && item.y >= 0 && item.width > 0 && item.height > 0 && item.width <= 100 && item.height <= 100 && item.x <= 100 && item.y <= 100;
}
export function xrayWarnings(items: XrayItem[]): string[] {
  const warnings: string[] = [];
  if (!items.some(i => i.kind === 'exit')) warnings.push('خروج اضطراری در این طبقه مشخص نشده است.');
  if (!items.some(i => i.kind === 'stairs')) warnings.push('راه‌پله در این طبقه مشخص نشده است.');
  return warnings;
}

export interface XrayPoint { x: number; y: number }
export interface XrayImageBounds { x: number; y: number; width: number; height: number }
/** Snap an opening to the closest straight wall, keeping the opening within that wall.
 * The item is positioned independently; later wall edits do not move it. */
export function snapOpeningToWall(item: XrayItem, walls: XrayItem[], radius = 0.6): XrayItem | null {
  if (item.kind !== 'door' && item.kind !== 'window') return null;
  let best: XrayItem | null = null;
  let bestDistance = radius;
  for (const wall of walls) {
    if (wall.kind !== 'wall' || wall.width < item.width || !validXrayItem(wall)) continue;
    const angle = wall.rotation * Math.PI / 180;
    const dx = item.x - wall.x, dy = item.y - wall.y;
    const along = dx * Math.cos(angle) + dy * Math.sin(angle);
    const across = -dx * Math.sin(angle) + dy * Math.cos(angle);
    const offset = Math.max(0, Math.min(wall.width - item.width, along));
    const distance = Math.hypot(along - offset, across);
    if (distance > bestDistance) continue;
    const x = wall.x + offset * Math.cos(angle), y = wall.y + offset * Math.sin(angle);
    const candidate = { ...item, x, y, height: wall.height, rotation: wall.rotation };
    if (!validXrayItem(candidate)) continue;
    bestDistance = distance; best = candidate;
  }
  return best;
}
/** Uniformly scale an image around the first selected point; no stretching or rotation. */
export function calibrateXrayImage(bounds: XrayImageBounds, a: XrayPoint, b: XrayPoint, meters: number): XrayImageBounds | null {
  if (![bounds.x, bounds.y, bounds.width, bounds.height, a.x, a.y, b.x, b.y, meters].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0 || meters <= 0) return null;
  const measured = Math.hypot(b.x - a.x, b.y - a.y);
  if (measured < 0.05) return null;
  const factor = meters / measured;
  if (factor < 0.01 || factor > 100 || bounds.width * factor > 2000 || bounds.height * factor > 2000) return null;
  return { x: a.x + (bounds.x - a.x) * factor, y: a.y + (bounds.y - a.y) * factor, width: bounds.width * factor, height: bounds.height * factor };
}
