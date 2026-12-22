const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const children = (el: Element, name: string) => Array.from(el.children).filter(child => child.namespaceURI === W && child.localName === name);

type Alignment = 'right' | 'left' | 'center' | 'justify';
type Direction = 'rtl' | 'ltr';
/** Map only explicit properties; style-inherited direction is unknown to this importer. */
export function docxParagraphFormatting(properties: Element[]): { attrs: { demoDirection?: Direction; textAlign?: Alignment }; incomplete: boolean } {
  if (properties.length !== 1) return { attrs: {}, incomplete: properties.length > 1 };
  const pPr = properties[0], bidi = children(pPr, 'bidi'), jc = children(pPr, 'jc');
  const attrs: { demoDirection?: Direction; textAlign?: Alignment } = {};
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
  return { attrs, incomplete };
}
