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
