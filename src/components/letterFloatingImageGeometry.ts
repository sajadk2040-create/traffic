import { demoPageDimensions, normalizeDemoPageLayout, type DemoPageLayout } from '../sim/letterPageLayoutDemo';

/**
 * Experimental geometry for one nominal sheet.
 * Coordinates are integer ten-thousandths of the physical page from its top-left.
 * The page is schematic; a Word anchor belongs to the page containing its paragraph,
 * not necessarily page one. Text wrapping and real pagination are not modelled here.
 */
export type DemoFloatingPosition = { x: number; y: number };
export type DemoFloatingGeometry = {
  position: DemoFloatingPosition;
  widthPx: number;
  heightPx: number;
  xMm: number;
  yMm: number;
};
const UNITS = 10000, MM_PER_PX = 25.4 / 96;
const finitePositive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const finiteUnit = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= UNITS;
export function isDemoFloatingPosition(value: unknown): value is DemoFloatingPosition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const position = value as Record<string, unknown>;
  return finiteUnit(position.x) && finiteUnit(position.y);
}

/** Scale oversized images proportionally, then clamp their top-left to keep them on the nominal page. */
export function demoFloatingGeometry(layout: unknown, position: unknown, widthPx: unknown, heightPx: unknown): DemoFloatingGeometry | null {
  if (!isDemoFloatingPosition(position) || !finitePositive(widthPx) || !finitePositive(heightPx) || widthPx > 100000 || heightPx > 100000) return null;
  const page = demoPageDimensions(normalizeDemoPageLayout(layout));
  const scale = Math.min(1, page.width / (widthPx * MM_PER_PX), page.height / (heightPx * MM_PER_PX));
  const w = widthPx * scale, h = heightPx * scale;
  const maxX = Math.max(0, page.width - w * MM_PER_PX), maxY = Math.max(0, page.height - h * MM_PER_PX);
  // Floor the stored fraction so quantization cannot place an edge beyond the page.
  const x = Math.min(position.x, Math.floor(maxX / page.width * UNITS));
  const y = Math.min(position.y, Math.floor(maxY / page.height * UNITS));
  return { position: { x, y }, widthPx: w, heightPx: h, xMm: x / UNITS * page.width, yMm: y / UNITS * page.height };
}

/** Convert a pointer in viewport coordinates to a bounded page-relative position. */
export function demoFloatingPositionFromPoint(pageRect: { left: number; top: number; width: number; height: number }, left: number, top: number): DemoFloatingPosition | null {
  if (![pageRect.left, pageRect.top, pageRect.width, pageRect.height, left, top].every(Number.isFinite) || pageRect.width <= 0 || pageRect.height <= 0) return null;
  const clamp = (n: number) => Math.min(UNITS, Math.max(0, Math.round(n * UNITS)));
  return { x: clamp((left - pageRect.left) / pageRect.width), y: clamp((top - pageRect.top) / pageRect.height) };
}

/** Returns physical offsets; the Word library consumes EMUs, not pixels or twips. */
export function demoFloatingWordOffsets(layout: DemoPageLayout, position: DemoFloatingPosition, widthPx: number, heightPx: number): { x: number; y: number; widthPx: number; heightPx: number } | null {
  const geometry = demoFloatingGeometry(layout, position, widthPx, heightPx);
  return geometry && { x: Math.round(geometry.xMm * 36000), y: Math.round(geometry.yMm * 36000), widthPx: geometry.widthPx, heightPx: geometry.heightPx };
}

/** Max logical pixel width at a fixed top-left; a smaller result means resizing is unavailable. */
export function demoFloatingResizeLimit(layout: unknown, position: DemoFloatingPosition, ratio: number): number {
  if (!isDemoFloatingPosition(position) || !Number.isFinite(ratio) || ratio <= 0) return 0;
  const page = demoPageDimensions(normalizeDemoPageLayout(layout));
  const availableWidth = page.width * (1 - position.x / UNITS) / MM_PER_PX;
  const availableHeight = page.height * (1 - position.y / UNITS) / MM_PER_PX;
  return Math.max(0, Math.floor(Math.min(480, availableWidth, availableHeight / ratio, 800 / ratio)));
}
