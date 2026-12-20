import { Extension, getSchema, type JSONContent } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, FontSize, Color } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';
import { Image } from '@tiptap/extension-image';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';

export const DEMO_LINE_HEIGHTS = ['1', '1.15', '1.5', '2'] as const;
export const DEMO_SYMBOLS = [
  { label: 'نیم‌فاصله', text: '\u200c' }, { label: 'فاصله نشکن', text: '\u00a0' },
  { label: 'گیومه باز', text: '«' }, { label: 'گیومه بسته', text: '»' },
  { label: 'ویرگول فارسی', text: '،' }, { label: 'نقطه‌ویرگول فارسی', text: '؛' },
  { label: 'علامت سؤال فارسی', text: '؟' }, { label: 'خط تیره بلند', text: '—' },
  { label: 'درجه', text: '°' }, { label: 'درصد فارسی', text: '٪' },
] as const;
const allowedBlockValue = (key: 'demoLineHeight' | 'demoDirection', value: string | null) => value === null || (key === 'demoLineHeight' ? (DEMO_LINE_HEIGHTS as readonly string[]).includes(value) : ['rtl', 'ltr'].includes(value));
export const DEMO_CELL_BACKGROUNDS = { sky: '#e0f2fe', teal: '#ccfbf1', amber: '#fef3c7', white: '#ffffff' } as const;
export const DEMO_CELL_BORDERS = { thin: '1px', medium: '2px', thick: '3px' } as const;
const hasKey = (collection: object, value: unknown): value is string => typeof value === 'string' && Object.prototype.hasOwnProperty.call(collection, value);
const DemoCellFormatting = Extension.create({
  name: 'demoCellFormatting',
  addGlobalAttributes() { return [{ types: ['tableCell', 'tableHeader'], attributes: {
    demoCellBackground: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-background'); return hasKey(DEMO_CELL_BACKGROUNDS, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_BACKGROUNDS, attrs.demoCellBackground) ? { 'data-demo-cell-background': attrs.demoCellBackground, style: `background-color: ${DEMO_CELL_BACKGROUNDS[attrs.demoCellBackground as keyof typeof DEMO_CELL_BACKGROUNDS]}` } : {} },
    demoCellBorder: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-border'); return hasKey(DEMO_CELL_BORDERS, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_BORDERS, attrs.demoCellBorder) ? { 'data-demo-cell-border': attrs.demoCellBorder, style: `border-width: ${DEMO_CELL_BORDERS[attrs.demoCellBorder as keyof typeof DEMO_CELL_BORDERS]}` } : {} },
  } }]; },
});
const DemoParagraphFormat = Extension.create({
  name: 'demoParagraphFormat',
  addGlobalAttributes() { return [{ types: ['paragraph', 'heading'], attributes: {
    demoLineHeight: { default: null, parseHTML: element => allowedBlockValue('demoLineHeight', element.style.lineHeight || null) ? element.style.lineHeight || null : null, renderHTML: attrs => attrs.demoLineHeight && allowedBlockValue('demoLineHeight', attrs.demoLineHeight) ? { style: `line-height: ${attrs.demoLineHeight}` } : {} },
    demoDirection: { default: null, parseHTML: element => allowedBlockValue('demoDirection', element.getAttribute('dir')) ? element.getAttribute('dir') : null, renderHTML: attrs => attrs.demoDirection && allowedBlockValue('demoDirection', attrs.demoDirection) ? { dir: attrs.demoDirection } : {} },
  } }]; },
});
/** Updates selected text blocks in one undoable transaction, within the sample schema. */
export function setDemoBlockAttribute(tr: Transaction, key: 'demoLineHeight' | 'demoDirection', value: string | null): boolean {
  if (!allowedBlockValue(key, value)) return false;
  const { $from, empty, ranges } = tr.selection;
  const positions = new Set<number>();
  ranges.forEach(range => tr.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos) => { if (node.type.name === 'paragraph' || node.type.name === 'heading') positions.add(pos); }));
  if (empty) for (let depth = $from.depth; depth > 0; depth--) { const node = $from.node(depth); if (node.type.name === 'paragraph' || node.type.name === 'heading') { positions.add($from.before(depth)); break; } }
  let changed = false;
  positions.forEach(pos => { const node = tr.doc.nodeAt(pos); if (node && node.attrs[key] !== value) { tr.setNodeMarkup(pos, undefined, { ...node.attrs, [key]: value }); changed = true; } });
  return changed;
}

// The picker is the only supported image insertion path in this local demo.
// This is not a security boundary or a production HTML ingestion pipeline.
const DemoLocalImage = Image.extend({
  parseHTML() { return []; },
  addInputRules() { return []; },
  addAttributes() { return { ...this.parent?.(), src: { default: null, renderHTML: attrs => demoImageDataUrlAllowed(attrs.src) ? { src: attrs.src } : {} } }; },
}).configure({ allowBase64: true, resize: false });

/** In-memory illustration only; not a security validator or production import format. */
export const demoLetterExtensions = [
  StarterKit.configure({ link: false }), TextStyle, FontSize, Color,
  DemoParagraphFormat, TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit.configure({ table: { resizable: false, renderWrapper: true } }), DemoCellFormatting, DemoLocalImage,
];
export const demoLetterSchema = () => getSchema(demoLetterExtensions);
export const demoLetterDocumentFromText = (text: string): JSONContent => ({ type: 'doc', content: text.split('\n').map(line => ({ type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}) })) });
