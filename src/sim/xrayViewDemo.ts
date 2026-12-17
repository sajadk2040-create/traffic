/** Fictional viewing data only. No real plans or access grants are loaded. */
export type DemoXrayLayer = 'egress' | 'water' | 'gas';
export interface DemoXrayMark { id: string; layer: DemoXrayLayer; label: string; x: number; y: number }
export interface DemoXrayFloor { id: string; label: string; information: 'synthetic' | 'missing'; marks: DemoXrayMark[] }
export const DEMO_XRAY_FLOORS: DemoXrayFloor[] = [
  { id: 'G', label: 'همکف', information: 'synthetic', marks: [
    { id: 'exit', layer: 'egress', label: 'خروج فرضی', x: 12, y: 50 },
    { id: 'stairs', layer: 'egress', label: 'راه‌پله فرضی', x: 72, y: 28 },
    { id: 'gas', layer: 'gas', label: 'شیر گاز فرضی', x: 47, y: 72 },
    { id: 'water', layer: 'water', label: 'شیر آب فرضی', x: 82, y: 70 },
  ] },
  { id: 'F1', label: 'طبقه اول', information: 'synthetic', marks: [
    { id: 'stairs', layer: 'egress', label: 'راه‌پله فرضی', x: 72, y: 28 },
    { id: 'exit', layer: 'egress', label: 'مسیر خروج فرضی', x: 30, y: 58 },
  ] },
  { id: 'F2', label: 'طبقه دوم', information: 'missing', marks: [] },
  { id: 'R', label: 'پشت‌بام', information: 'missing', marks: [] },
];
export function visibleDemoXrayMarks(floorId: string | null, layers: DemoXrayLayer[]): DemoXrayMark[] {
  const floor = DEMO_XRAY_FLOORS.find(f => f.id === floorId);
  if (!floor || floor.information !== 'synthetic') return [];
  return floor.marks.filter(mark => layers.includes(mark.layer));
}
