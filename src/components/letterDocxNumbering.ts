/** Conservative, flat-list subset of Word numbering. Other forms remain plain text. */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NUMBERING_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering';
const NUMBERING_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml';
type Definition = { kind: 'bulletList' | 'orderedList'; style: string; start: number };
const children = (el: Element, name: string) => Array.from(el.children).filter(node => node.namespaceURI === W && node.localName === name);
const attr = (el: Element, key: string) => el.getAttributeNS(W, key);
function integer(value: string | null): number | null {
  if (!value || !/^\d{1,10}$/.test(value)) return null;
  const number = Number(value); return Number.isSafeInteger(number) && number >= 0 && number <= 2147483647 ? number : null;
}
export function parseDemoDocxNumbering(types: Document, rels: Document, doc: Document): Map<string, Definition> {
  const result = new Map<string, Definition>();
  const declared = Array.from(types.getElementsByTagNameNS(CT, 'Override')).filter(el => el.getAttribute('PartName') === '/word/numbering.xml' && el.getAttribute('ContentType') === NUMBERING_TYPE);
  const links = Array.from(rels.getElementsByTagNameNS(REL, 'Relationship')).filter(el => el.getAttribute('Type') === NUMBERING_REL);
  if (declared.length !== 1 || links.length !== 1 || !['', 'internal'].includes((links[0].getAttribute('TargetMode') ?? '').toLowerCase()) || !['numbering.xml', '/word/numbering.xml'].includes(links[0].getAttribute('Target') ?? '') || doc.documentElement.namespaceURI !== W || doc.documentElement.localName !== 'numbering') return result;
  const abstracts = new Map<string, Definition | null>();
  for (const item of children(doc.documentElement, 'abstractNum')) {
    const id = integer(attr(item, 'abstractNumId')); if (id === null) continue;
    const key = String(id), levels = children(item, 'lvl').filter(level => integer(attr(level, 'ilvl')) === 0);
    let definition: Definition | null = null;
    if (levels.length === 1) {
      const level = levels[0], formats = children(level, 'numFmt'), texts = children(level, 'lvlText'), starts = children(level, 'start');
      const format = formats.length === 1 ? attr(formats[0], 'val') : null, text = texts.length === 1 ? attr(texts[0], 'val') : null;
      const start = starts.length === 0 ? 1 : starts.length === 1 ? integer(attr(starts[0], 'val')) : null;
      if (start !== null && !children(level, 'isLgl').length && !children(level, 'lvlRestart').length) {
        if (format === 'decimal' && text === '%1.') definition = { kind: 'orderedList', style: 'decimal', start };
        else if (format === 'lowerLetter' && text === '%1.') definition = { kind: 'orderedList', style: 'lower-alpha', start };
        else if (format === 'bullet' && text === '•') definition = { kind: 'bulletList', style: 'disc', start: 1 };
        else if (format === 'bullet' && text === '○') definition = { kind: 'bulletList', style: 'circle', start: 1 };
        else if (format === 'bullet' && text === '▪') definition = { kind: 'bulletList', style: 'square', start: 1 };
      }
    }
    abstracts.set(key, abstracts.has(key) ? null : definition);
  }
  const duplicates = new Set<string>();
  for (const item of children(doc.documentElement, 'num')) {
    const id = integer(attr(item, 'numId')); if (id === null || id === 0) continue;
    const key = String(id); if (result.has(key) || duplicates.has(key)) { result.delete(key); duplicates.add(key); continue; }
    const refs = children(item, 'abstractNumId'), abstractId = refs.length === 1 ? integer(attr(refs[0], 'val')) : null;
    const definition = abstractId === null ? null : abstracts.get(String(abstractId)); if (!definition) { duplicates.add(key); continue; }
    const overrides = children(item, 'lvlOverride'); let start = definition.start;
    if (overrides.length) {
      if (overrides.length !== 1 || integer(attr(overrides[0], 'ilvl')) !== 0 || children(overrides[0], 'lvl').length) { duplicates.add(key); continue; }
      const starts = children(overrides[0], 'startOverride'), override = starts.length === 1 ? integer(attr(starts[0], 'val')) : null;
      if (override === null) { duplicates.add(key); continue; }
      start = override;
    }
    result.set(key, { ...definition, start });
  }
  return result;
}
