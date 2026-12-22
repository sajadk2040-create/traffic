const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const children = (el: Element, name: string) => Array.from(el.children).filter(child => child.namespaceURI === W && child.localName === name);

type Alignment = 'right' | 'left' | 'center' | 'justify';
type Direction = 'rtl' | 'ltr';
type ParagraphAttrs = { demoDirection?: Direction; textAlign?: Alignment; demoSpaceBefore?: string; demoSpaceAfter?: string; demoLineHeight?: string };
/** Map only explicit properties; style-inherited direction is unknown to this importer. */
export function docxParagraphFormatting(properties: Element[]): { attrs: ParagraphAttrs; incomplete: boolean; spacingIncomplete: boolean } {
  if (properties.length !== 1) return { attrs: {}, incomplete: properties.length > 1, spacingIncomplete: properties.length > 1 };
  const pPr = properties[0], bidi = children(pPr, 'bidi'), jc = children(pPr, 'jc');
  const attrs: ParagraphAttrs = {};
  let incomplete = bidi.length > 1 || jc.length > 1;
  if (bidi.length === 1) {
    const raw = bidi[0].getAttributeNS(W, 'val');
    const value = raw === null ? 'true' : raw.toLowerCase();
    if (['1', 'true', 'on'].includes(value)) attrs.demoDirection = 'rtl';
    else if (['0', 'false', 'off'].includes(value)) attrs.demoDirection = 'ltr';
    else incomplete = true;
  }
  if (jc.length === 1) {
    const value = (jc[0].getAttributeNS(W, 'val') ?? '').toLowerCase();
    if (value === 'center') attrs.textAlign = 'center';
    else if (value === 'both') attrs.textAlign = 'justify';
    else if (['left', 'right', 'start', 'end'].includes(value) && attrs.demoDirection) {
      // Word interprets left/start and right/end relative to paragraph direction.
      const start = value === 'left' || value === 'start';
      attrs.textAlign = start === (attrs.demoDirection === 'ltr') ? 'left' : 'right';
    } else incomplete = true;
  }
  const spacing = children(pPr, 'spacing');
  let spacingIncomplete = spacing.length > 1;
  if (spacing.length === 1) {
    const el = spacing[0], get = (name: string) => el.getAttributeNS(W, name);
    const parse = (value: string | null): number | null => value !== null && /^\d{1,6}$/.test(value) ? Number(value) : null;
    const falseValue = (value: string | null) => value === null || ['0', 'false', 'off'].includes(value.toLowerCase());
    for (const [side, key] of [['before', 'demoSpaceBefore'], ['after', 'demoSpaceAfter']] as const) {
      const raw = get(side), auto = get(`${side}Autospacing`), lines = get(`${side}Lines`);
      // Both spellings occur in real documents; reject ambiguous automatic/line-based spacing.
      const autoAlternate = get(`${side}AutoSpacing`);
      if (raw !== null || auto !== null || autoAlternate !== null || lines !== null) {
        const value = parse(raw), pixels = value === null ? NaN : value / 15;
        if (falseValue(auto) && falseValue(autoAlternate) && lines === null && [0, 4, 8, 12, 16, 24].includes(pixels)) attrs[key] = `${pixels}px`;
        else spacingIncomplete = true;
      }
    }
    const line = get('line'), rule = get('lineRule');
    if (line !== null || rule !== null) {
      const value = parse(line), values: Record<number, string> = { 240: '1', 276: '1.15', 360: '1.5', 480: '2' };
      if ((rule === null || rule === 'auto') && value !== null && Object.prototype.hasOwnProperty.call(values, value)) attrs.demoLineHeight = values[value];
      else spacingIncomplete = true;
    }
    if (Array.from(el.attributes).some(attribute => attribute.namespaceURI === W && !['before', 'after', 'beforeAutospacing', 'afterAutospacing', 'beforeAutoSpacing', 'afterAutoSpacing', 'beforeLines', 'afterLines', 'line', 'lineRule'].includes(attribute.localName))) spacingIncomplete = true;
  }
  return { attrs, incomplete, spacingIncomplete };
}
