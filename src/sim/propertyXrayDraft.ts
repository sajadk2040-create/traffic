import { validXrayItem, type XrayFloor, type XrayImageBounds, type XrayItem } from './propertyXrayBuilder';

// Drafts are intentionally portable plaintext. The limit applies to UTF-8 file bytes.
export const XRAY_DRAFT_MAX_BYTES = 12 * 1024 * 1024;
export const XRAY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export interface DraftBackground { dataUrl: string; bounds: XrayImageBounds; calibrated: boolean }
export interface XrayDraft { version: 2; renovationCode: string; plate: string; floors: XrayFloor[]; backgrounds: Record<string, DraftBackground> }

export function parseXrayDraft(value: unknown): XrayDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('format');
  const d = value as Record<string, unknown>;
  if ((d.version !== 1 && d.version !== 2) || typeof d.renovationCode !== 'string' || d.renovationCode.length > 100 || typeof d.plate !== 'string' || d.plate.length > 100 || !Array.isArray(d.floors) || d.floors.length < 1 || d.floors.length > 50) throw new Error('format');
  const ids = new Set<string>();
  const floors: XrayFloor[] = d.floors.map((f: unknown) => {
    if (!f || typeof f !== 'object' || Array.isArray(f)) throw new Error('floor');
    const v = f as Record<string, unknown>;
    if (typeof v.id !== 'string' || !v.id || v.id.length > 100 || ids.has(v.id) || typeof v.name !== 'string' || !v.name.trim() || v.name.length > 100 || !Array.isArray(v.items) || v.items.length > 1000) throw new Error('floor');
    ids.add(v.id); const itemIds = new Set<string>();
    const items: XrayItem[] = v.items.map((o: unknown) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('item');
      const i = o as XrayItem;
      if (typeof i.id !== 'string' || !i.id || i.id.length > 100 || itemIds.has(i.id) || !validXrayItem(i)) throw new Error('item');
      itemIds.add(i.id); return { id: i.id, kind: i.kind, x: i.x, y: i.y, width: i.width, height: i.height, rotation: i.rotation };
    });
    return { id: v.id, name: v.name, items };
  });
  // Null-prototype map prevents floor identifiers from becoming object properties/prototypes.
  const backgrounds: Record<string, DraftBackground> = Object.create(null);
  if (d.version === 2) {
    if (!Array.isArray(d.backgrounds) || d.backgrounds.length > floors.length) throw new Error('backgrounds');
    for (const entry of d.backgrounds) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('background');
      const b = entry as Record<string, unknown>;
      if (typeof b.floorId !== 'string' || !ids.has(b.floorId) || Object.prototype.hasOwnProperty.call(backgrounds, b.floorId) || typeof b.dataUrl !== 'string' || b.dataUrl.length > Math.ceil(XRAY_IMAGE_MAX_BYTES / 3) * 4 + 30 || typeof b.calibrated !== 'boolean' || !b.bounds || typeof b.bounds !== 'object') throw new Error('background');
      // Only raster data URLs; never permit SVG, remote URLs or arbitrary HTML.
      const prefix = b.dataUrl.startsWith('data:image/png;base64,iVBORw0KGgo') ? 'data:image/png;base64,' : b.dataUrl.startsWith('data:image/jpeg;base64,/9j/') ? 'data:image/jpeg;base64,' : '';
      const encoded = prefix ? b.dataUrl.slice(prefix.length) : '';
      if (!prefix || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error('image');
      const bounds = b.bounds as XrayImageBounds;
      if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || Math.abs(bounds.x) > 5000 || Math.abs(bounds.y) > 5000 || bounds.width <= 0 || bounds.height <= 0 || bounds.width > 2000 || bounds.height > 2000) throw new Error('bounds');
      backgrounds[b.floorId] = { dataUrl: b.dataUrl, bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }, calibrated: b.calibrated };
    }
  }
  return { version: 2, renovationCode: d.renovationCode, plate: d.plate, floors, backgrounds };
}

export function serializeXrayDraft(draft: XrayDraft): string {
  const text = JSON.stringify({ ...draft, backgrounds: Object.entries(draft.backgrounds).map(([floorId, background]) => ({ floorId, ...background })) });
  if (new TextEncoder().encode(text).length > XRAY_DRAFT_MAX_BYTES) throw new Error('size');
  return text;
}
