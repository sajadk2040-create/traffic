import type { JSONContent } from '@tiptap/core';
import { demoWordRaster } from './letterWordImageDemo';
import { crc32 } from '../utils/crc32';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const IMAGE_REL = `${R}/image`;

/** Only a fixed local media directory; never resolve a URL, escape or traversal. */
export function docxMediaNameAllowed(name: string): boolean {
  return name.length <= 140 && /^word\/media\/[A-Za-z0-9_][A-Za-z0-9_. -]*\.(?:png|jpe?g)$/i.test(name) && !name.includes('..');
}
const dataUri = (data: Uint8Array, mime: string): string => {
  let binary = '';
  for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
  return `data:${mime};base64,${btoa(binary)}`;
};

/** Reject PNG chunks with a bad CRC; this detects corruption, not malicious imagery. */
function pngChunksIntact(data: Uint8Array): boolean {
  if (data.length < 20) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength); let offset = 8;
  while (offset + 12 <= data.length) {
    const length = view.getUint32(offset), end = offset + 12 + length;
    if (String.fromCharCode(...data.subarray(offset + 4, offset + 8)) === 'acTL') return false;
    if (end > data.length || crc32(data.subarray(offset + 4, offset + 8 + length)) !== view.getUint32(offset + 8 + length)) return false;
    offset = end;
  }
  return offset === data.length;
}

export function createDocxImageReader(types: Document, relationships: Document | null, readMedia: (name: string) => Uint8Array | null) {
  const references = new Map<string, string | null>();
  if (relationships) for (const entry of Array.from(relationships.getElementsByTagNameNS(REL, 'Relationship'))) {
    const id = entry.getAttribute('Id'); if (!id) continue;
    const type = entry.getAttribute('Type'), mode = (entry.getAttribute('TargetMode') ?? '').toLowerCase(), target = entry.getAttribute('Target') ?? '';
    const name = target.startsWith('/word/media/') ? target.slice(1) : target.startsWith('media/') ? `word/${target}` : '';
    const valid = type === IMAGE_REL && ['', 'internal'].includes(mode) && docxMediaNameAllowed(name);
    references.set(id, references.has(id) ? null : valid ? name : null);
  }
  const mimeFor = (name: string): string | null => {
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const overrides = Array.from(types.getElementsByTagNameNS(CT, 'Override')).filter(el => el.getAttribute('PartName') === `/${name}`);
    const defaults = Array.from(types.getElementsByTagNameNS(CT, 'Default')).filter(el => (el.getAttribute('Extension') ?? '').toLowerCase() === ext);
    if (overrides.length > 1 || (!overrides.length && defaults.length !== 1)) return null;
    const mime = (overrides[0] ?? defaults[0])?.getAttribute('ContentType');
    return ext === 'png' && mime === 'image/png' ? mime : ['jpg', 'jpeg'].includes(ext) && mime === 'image/jpeg' ? mime : null;
  };
  const cache = new Map<string, { src: string; width: number; height: number } | null>();
  const raster = (name: string) => {
    if (cache.has(name)) return cache.get(name) ?? null;
    const mime = mimeFor(name), bytes = mime && readMedia(name);
    const src = bytes && mime ? dataUri(bytes, mime) : '';
    const parsed = src && bytes && (mime !== 'image/png' || pngChunksIntact(bytes)) ? demoWordRaster(src) : null;
    const value = parsed && ((mime === 'image/png' && parsed.type === 'png') || (mime === 'image/jpeg' && parsed.type === 'jpg')) ? { src, width: parsed.naturalWidth, height: parsed.naturalHeight } : null;
    cache.set(name, value); return value;
  };
  /** Only an untransformed, inline, standalone picture can become a block image. */
  const imageForParagraph = (p: Element): { node: JSONContent; noAlt: boolean; resized: boolean } | null => {
    const drawings = p.getElementsByTagNameNS(W, 'drawing');
    if (drawings.length !== 1 || p.getElementsByTagNameNS(W, 'pict').length || p.getElementsByTagNameNS(W, 'object').length || p.getElementsByTagNameNS(W, 'br').length || p.getElementsByTagNameNS(W, 'tab').length || Array.from(p.getElementsByTagNameNS(W, 't')).some(node => (node.textContent ?? '').trim())) return null;
    const drawing = drawings[0];
    for (let parent = drawing.parentElement; parent && parent !== p; parent = parent.parentElement) {
      if (parent.namespaceURI === W && ['del', 'moveFrom'].includes(parent.localName)) return null;
      if (parent.namespaceURI === W && parent.localName === 'r') {
        const properties = Array.from(parent.children).find(child => child.namespaceURI === W && child.localName === 'rPr');
        if (properties && Array.from(properties.children).some(child => child.namespaceURI === W && ['vanish', 'webHidden'].includes(child.localName) && !['0', 'false', 'off'].includes((child.getAttributeNS(W, 'val') ?? '').toLowerCase()))) return null;
      }
    }
    const inline = drawing.getElementsByTagNameNS(WP, 'inline'), anchor = drawing.getElementsByTagNameNS(WP, 'anchor');
    if (inline.length !== 1 || anchor.length || inline[0].getElementsByTagNameNS(PIC, 'pic').length !== 1) return null;
    const picture = inline[0].getElementsByTagNameNS(PIC, 'pic')[0], blips = picture.getElementsByTagNameNS(A, 'blip');
    const hidden = (node: Element) => !['', '0', 'false', 'off'].includes((node.getAttribute('hidden') ?? '').toLowerCase());
    if (Array.from(inline[0].getElementsByTagNameNS(WP, 'docPr')).some(hidden) || Array.from(picture.getElementsByTagNameNS(PIC, 'cNvPr')).some(hidden) || picture.getElementsByTagNameNS(A, 'noFill').length) return null;
    const harmlessDpi = (child: Element) => child.namespaceURI === A && child.localName === 'extLst' && Array.from(child.children).every(ext => ext.namespaceURI === A && ext.localName === 'ext' && Array.from(ext.children).every(value => value.namespaceURI === A14 && value.localName === 'useLocalDpi' && ['0', '1'].includes(value.getAttribute('val') ?? '') && !value.children.length));
    if (blips.length !== 1 || blips[0].getAttributeNS(R, 'link') || !Array.from(blips[0].children).every(harmlessDpi)) return null;
    const id = blips[0].getAttributeNS(R, 'embed'), name = id ? references.get(id) : null;
    if (!name) return null;
    if (picture.getElementsByTagNameNS(A, 'custGeom').length || Array.from(picture.getElementsByTagNameNS(A, 'prstGeom')).some(shape => shape.getAttribute('prst') !== 'rect')) return null;
    for (const fill of Array.from(picture.getElementsByTagNameNS(A, 'fillRect'))) if (['l', 'r', 't', 'b'].some(key => Number(fill.getAttribute(key) ?? 0) !== 0)) return null;
    for (const crop of Array.from(picture.getElementsByTagNameNS(A, 'srcRect'))) if (['l', 'r', 't', 'b'].some(key => Number(crop.getAttribute(key) ?? 0) !== 0)) return null;
    for (const xfrm of Array.from(picture.getElementsByTagNameNS(A, 'xfrm'))) if (Number(xfrm.getAttribute('rot') ?? 0) !== 0 || ['flipH', 'flipV'].some(key => !['', '0', 'false', 'off'].includes((xfrm.getAttribute(key) ?? '').toLowerCase()))) return null;
    const data = raster(name); if (!data) return null;
    const extent = inline[0].getElementsByTagNameNS(WP, 'extent')[0], cx = Number(extent?.getAttribute('cx'));
    const rawWidth = Number.isFinite(cx) && cx > 0 ? Math.round(cx / 9525) : 320;
    const width = Math.min(480, Math.max(40, rawWidth));
    const desc = inline[0].getElementsByTagNameNS(WP, 'docPr')[0]?.getAttribute('descr') ?? '';
    const alt = desc.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120);
    return { node: { type: 'image', attrs: { src: data.src, alt: alt || 'تصویر واردشده از Word', width, height: null } }, noAlt: !alt, resized: width !== rawWidth };
  };
  return { imageForParagraph };
}
