/** Local layout illustration only. It does not paginate, print, or certify a document. */
export const DEMO_MARGIN_MIN = 5;
export const DEMO_MARGIN_MAX = 50;
export const DEMO_MARGIN_VALUES = Array.from({ length: DEMO_MARGIN_MAX - DEMO_MARGIN_MIN + 1 }, (_, i) => i + DEMO_MARGIN_MIN);
export type DemoPageLayout = {
  size: 'A4' | 'A5'; orientation: 'portrait' | 'landscape';
  margins: { top: number; right: number; bottom: number; left: number };
  header: string; footer: string; showPageNumber: boolean;
};
export function defaultDemoPageLayout(): DemoPageLayout {
  return { size: 'A4', orientation: 'portrait', margins: { top: 20, right: 20, bottom: 20, left: 20 }, header: '', footer: '', showPageNumber: false };
}
export function normalizeDemoPageLayout(input: unknown): DemoPageLayout {
  const defaults = defaultDemoPageLayout();
  const data = input && typeof input === 'object' ? input as Partial<DemoPageLayout> : {};
  const margins = data.margins && typeof data.margins === 'object' ? data.margins : defaults.margins;
  const margin = (value: unknown, fallback: number) => typeof value === 'number' && Number.isInteger(value) && value >= DEMO_MARGIN_MIN && value <= DEMO_MARGIN_MAX ? value : fallback;
  return {
    size: data.size === 'A5' ? 'A5' : 'A4',
    orientation: data.orientation === 'landscape' ? 'landscape' : 'portrait',
    margins: { top: margin(margins.top, defaults.margins.top), right: margin(margins.right, defaults.margins.right), bottom: margin(margins.bottom, defaults.margins.bottom), left: margin(margins.left, defaults.margins.left) },
    header: typeof data.header === 'string' ? data.header.slice(0, 120) : '',
    footer: typeof data.footer === 'string' ? data.footer.slice(0, 120) : '',
    showPageNumber: data.showPageNumber === true,
  };
}
export function demoPageDimensions(layout: DemoPageLayout): { width: number; height: number } {
  const [width, height] = layout.size === 'A5' ? [148, 210] : [210, 297];
  return layout.orientation === 'landscape' ? { width: height, height: width } : { width, height };
}
/** Canonical comparison for prepared-file freshness, not a signature or security hash. */
export function demoPageLayoutKey(layout: unknown): string {
  return JSON.stringify(normalizeDemoPageLayout(layout));
}
