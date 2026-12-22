import { DEMO_CELL_BACKGROUNDS } from './letterCellPalette';
import { Extension, getSchema, type JSONContent } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { CellSelection, isInTable, selectionCell, TableMap } from '@tiptap/pm/tables';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, FontSize, FontFamily, Color } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';
import { Image } from '@tiptap/extension-image';
import { Highlight } from '@tiptap/extension-highlight';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { demoImageDataUrlAllowed } from '../sim/letterImageDemo';
import { demoImageNodeView } from './letterImageNodeView';
import { demoSearchHighlightPlugin } from './letterEditorSearchHighlight';
import { DemoInlineReferenceMark } from './letterInlineReference';
import { DemoTableColumnResize, DemoTableView } from './letterTableResize';
import { DemoTableRowResize } from './letterTableRowResize';
import { DemoPageBreak } from './letterPageBreak';
import { DemoWordTableOfContents } from './letterWordTableOfContents';
import { demoImageAlignment } from './letterImageAlignment';
import { DemoBookmark } from './letterBookmark';
import { DemoBookmarkLink } from './letterBookmarkLink';
import { validDemoCellEdges } from './letterTableBorders';
import { DemoTableDrag } from './letterTableDrag';
import { DemoTableQuickInsert } from './letterTableQuickInsert';
import { isDemoFloatingPosition } from './letterFloatingImageGeometry';

export const DEMO_LINE_HEIGHTS = ['1', '1.15', '1.5', '2'] as const;
export const DEMO_PARAGRAPH_SPACING = ['0px', '4px', '8px', '12px', '16px', '24px'] as const;
export const DEMO_BULLET_STYLES = ['disc', 'circle', 'square'] as const;
export const DEMO_NUMBER_STYLES = ['decimal', 'persian', 'lower-alpha'] as const;
export type DemoBlockAttribute = 'demoLineHeight' | 'demoDirection' | 'demoSpaceBefore' | 'demoSpaceAfter';
export const DEMO_SYMBOLS = [
  { label: 'نیم‌فاصله', text: '\u200c' }, { label: 'فاصله نشکن', text: '\u00a0' },
  { label: 'گیومه باز', text: '«' }, { label: 'گیومه بسته', text: '»' },
  { label: 'ویرگول فارسی', text: '،' }, { label: 'نقطه‌ویرگول فارسی', text: '؛' },
  { label: 'علامت سؤال فارسی', text: '؟' }, { label: 'خط تیره بلند', text: '—' },
  { label: 'درجه', text: '°' }, { label: 'درصد فارسی', text: '٪' },
] as const;
const allowedBlockValue = (key: DemoBlockAttribute, value: string | null) => value === null || (key === 'demoLineHeight' ? (DEMO_LINE_HEIGHTS as readonly string[]).includes(value) : key === 'demoDirection' ? ['rtl', 'ltr'].includes(value) : (DEMO_PARAGRAPH_SPACING as readonly string[]).includes(value));
export { DEMO_CELL_BACKGROUNDS } from './letterCellPalette';
export const DEMO_CELL_BORDERS = { thin: '1px', medium: '2px', thick: '3px' } as const;
export const DEMO_CELL_BORDER_COLORS = { slate: '#94a3b8', black: '#0f172a', blue: '#0369a1', teal: '#0f766e', red: '#b91c1c' } as const;
export const DEMO_CELL_BORDER_STYLES = { solid: 'solid', dashed: 'dashed', dotted: 'dotted' } as const;
export const DEMO_CELL_VERTICAL_ALIGN = { top: 'top', middle: 'middle', bottom: 'bottom' } as const;
const hasKey = (collection: object, value: unknown): value is string => typeof value === 'string' && Object.prototype.hasOwnProperty.call(collection, value);
const DemoCellFormatting = Extension.create({
  name: 'demoCellFormatting',
  addGlobalAttributes() { return [{ types: ['tableCell', 'tableHeader'], attributes: {
    demoCellBackground: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-background'); return hasKey(DEMO_CELL_BACKGROUNDS, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_BACKGROUNDS, attrs.demoCellBackground) ? { 'data-demo-cell-background': attrs.demoCellBackground, style: `background-color: ${DEMO_CELL_BACKGROUNDS[attrs.demoCellBackground as keyof typeof DEMO_CELL_BACKGROUNDS]}` } : {} },
    demoCellVerticalAlign: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-vertical-align'); return hasKey(DEMO_CELL_VERTICAL_ALIGN, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_VERTICAL_ALIGN, attrs.demoCellVerticalAlign) ? { 'data-demo-cell-vertical-align': attrs.demoCellVerticalAlign, style: `vertical-align: ${DEMO_CELL_VERTICAL_ALIGN[attrs.demoCellVerticalAlign as keyof typeof DEMO_CELL_VERTICAL_ALIGN]}` } : {} },
    demoCellBorder: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-border'); return hasKey(DEMO_CELL_BORDERS, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_BORDERS, attrs.demoCellBorder) ? { 'data-demo-cell-border': attrs.demoCellBorder, style: `border-width: ${DEMO_CELL_BORDERS[attrs.demoCellBorder as keyof typeof DEMO_CELL_BORDERS]}` } : {} },
    demoCellBorderColor: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-border-color'); return hasKey(DEMO_CELL_BORDER_COLORS, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_BORDER_COLORS, attrs.demoCellBorderColor) ? { 'data-demo-cell-border-color': attrs.demoCellBorderColor, style: `border-color: ${DEMO_CELL_BORDER_COLORS[attrs.demoCellBorderColor as keyof typeof DEMO_CELL_BORDER_COLORS]}` } : {} },
    demoCellBorderStyle: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-border-style'); return hasKey(DEMO_CELL_BORDER_STYLES, value) ? value : null; }, renderHTML: attrs => hasKey(DEMO_CELL_BORDER_STYLES, attrs.demoCellBorderStyle) ? { 'data-demo-cell-border-style': attrs.demoCellBorderStyle, style: `border-style: ${DEMO_CELL_BORDER_STYLES[attrs.demoCellBorderStyle as keyof typeof DEMO_CELL_BORDER_STYLES]}` } : {} },
    demoCellEdges: { default: null, parseHTML: element => { const value = element.getAttribute('data-demo-cell-edges'); return validDemoCellEdges(value) ? value : null; }, renderHTML: attrs => {
      const value = attrs.demoCellEdges; if (!validDemoCellEdges(value)) return {};
      const style = ['top', 'right', 'bottom', 'left'].filter((_edge, index) => value[index] === '0').map(edge => `border-${edge}-style: none`).join('; ');
      return { 'data-demo-cell-edges': value, ...(style ? { style } : {}) };
    } },
  } }]; },
});
/** Explicitly select a row, column or complete table without changing its contents. */
export function selectDemoTableRange(state: EditorState, tr: Transaction, kind: 'row' | 'column' | 'table'): boolean {
  if (!isInTable(state)) return false;
  const cell = selectionCell(state);
  if (kind === 'row') tr.setSelection(CellSelection.rowSelection(tr.doc.resolve(cell.pos)));
  else if (kind === 'column') tr.setSelection(CellSelection.colSelection(tr.doc.resolve(cell.pos)));
  else {
    const table = cell.node(-1), start = cell.start(-1), map = TableMap.get(table);
    tr.setSelection(CellSelection.create(tr.doc, start + map.map[0], start + map.map[map.map.length - 1]));
  }
  return true;
}
type DemoCellAttribute = 'demoCellBackground' | 'demoCellBorder' | 'demoCellBorderColor' | 'demoCellBorderStyle' | 'demoCellVerticalAlign';
const cellAllowedValues: Record<DemoCellAttribute, object> = { demoCellBackground: DEMO_CELL_BACKGROUNDS, demoCellBorder: DEMO_CELL_BORDERS, demoCellBorderColor: DEMO_CELL_BORDER_COLORS, demoCellBorderStyle: DEMO_CELL_BORDER_STYLES, demoCellVerticalAlign: DEMO_CELL_VERTICAL_ALIGN };
function selectedDemoCells(state: EditorState): number[] {
  if (!isInTable(state)) return [];
  const positions: number[] = [];
  if (state.selection instanceof CellSelection) state.selection.forEachCell((_node, pos) => positions.push(pos));
  else positions.push(selectionCell(state).pos);
  return positions;
}
export function getDemoCellAttribute(state: EditorState, key: DemoCellAttribute): string {
  const values = new Set(selectedDemoCells(state).map(pos => state.doc.nodeAt(pos)?.attrs[key] ?? ''));
  return values.size > 1 ? 'mixed' : [...values][0] ?? '';
}
/** Apply to every selected cell, even when the anchor already has the chosen value. */
export function setDemoCellAttribute(state: EditorState, tr: Transaction, key: DemoCellAttribute, value: string | null): boolean {
  if (value !== null && !hasKey(cellAllowedValues[key], value)) return false;
  let changed = false;
  selectedDemoCells(state).forEach(pos => { const node = tr.doc.nodeAt(pos); if (node && node.attrs[key] !== value) { tr.setNodeMarkup(pos, undefined, { ...node.attrs, [key]: value }); changed = true; } });
  return changed;
}
const DemoListFormatting = Extension.create({
  name: 'demoListFormatting',
  addGlobalAttributes() {
    return ([['bulletList', DEMO_BULLET_STYLES], ['orderedList', DEMO_NUMBER_STYLES]] as const).map(([type, styles]) => ({ types: [type], attributes: {
      demoListStyle: { default: null, parseHTML: element => { const value = element.style.listStyleType; return (styles as readonly string[]).includes(value) ? value : null; }, renderHTML: attrs => (styles as readonly string[]).includes(attrs.demoListStyle) ? { style: `list-style-type: ${attrs.demoListStyle}` } : {} },
    } }));
  },
});
const DemoParagraphFormat = Extension.create({
  name: 'demoParagraphFormat',
  addGlobalAttributes() { return [{ types: ['paragraph', 'heading'], attributes: {
    demoLineHeight: { default: null, parseHTML: element => allowedBlockValue('demoLineHeight', element.style.lineHeight || null) ? element.style.lineHeight || null : null, renderHTML: attrs => attrs.demoLineHeight && allowedBlockValue('demoLineHeight', attrs.demoLineHeight) ? { style: `line-height: ${attrs.demoLineHeight}` } : {} },
    demoSpaceBefore: { default: null, parseHTML: element => allowedBlockValue('demoSpaceBefore', element.style.marginTop || null) ? element.style.marginTop || null : null, renderHTML: attrs => attrs.demoSpaceBefore && allowedBlockValue('demoSpaceBefore', attrs.demoSpaceBefore) ? { style: `margin-top: ${attrs.demoSpaceBefore}` } : {} },
    demoSpaceAfter: { default: null, parseHTML: element => allowedBlockValue('demoSpaceAfter', element.style.marginBottom || null) ? element.style.marginBottom || null : null, renderHTML: attrs => attrs.demoSpaceAfter && allowedBlockValue('demoSpaceAfter', attrs.demoSpaceAfter) ? { style: `margin-bottom: ${attrs.demoSpaceAfter}` } : {} },
    demoDirection: { default: null, parseHTML: element => allowedBlockValue('demoDirection', element.getAttribute('dir')) ? element.getAttribute('dir') : null, renderHTML: attrs => attrs.demoDirection && allowedBlockValue('demoDirection', attrs.demoDirection) ? { dir: attrs.demoDirection } : {} },
  } }]; },
});
/** Text blocks intersecting the current selection, including table cell selections. */
function selectedDemoBlocks(tr: Transaction): Set<number> {
  const { $from, empty, ranges } = tr.selection;
  const positions = new Set<number>();
  ranges.forEach(range => tr.doc.nodesBetween(range.$from.pos, range.$to.pos, (node, pos) => { if (node.type.name === 'paragraph' || node.type.name === 'heading') positions.add(pos); }));
  if (empty) for (let depth = $from.depth; depth > 0; depth--) { const node = $from.node(depth); if (node.type.name === 'paragraph' || node.type.name === 'heading') { positions.add($from.before(depth)); break; } }
  return positions;
}
/** Updates selected text blocks in one undoable transaction, within the sample schema. */
export function setDemoBlockAttribute(tr: Transaction, key: DemoBlockAttribute, value: string | null): boolean {
  if (!allowedBlockValue(key, value)) return false;
  let changed = false;
  selectedDemoBlocks(tr).forEach(pos => { const node = tr.doc.nodeAt(pos); if (node && node.attrs[key] !== value) { tr.setNodeMarkup(pos, undefined, { ...node.attrs, [key]: value }); changed = true; } });
  return changed;
}
/** Returns a mixed value when the selection spans differing styles. */
export function getDemoBlockStyle(tr: Transaction): string {
  const styles = new Set<string>();
  selectedDemoBlocks(tr).forEach(pos => { const node = tr.doc.nodeAt(pos); if (node) styles.add(node.type.name === 'paragraph' ? '0' : [1, 2, 3].includes(node.attrs.level) ? String(node.attrs.level) : 'other'); });
  return styles.size === 1 ? [...styles][0] : 'mixed';
}
/** Change paragraph/heading without dropping supported direction, spacing and alignment. */
export function setDemoBlockStyle(tr: Transaction, level: 0 | 1 | 2 | 3): boolean {
  if (![0, 1, 2, 3].includes(level)) return false;
  const type = tr.doc.type.schema.nodes[level === 0 ? 'paragraph' : 'heading'];
  let changed = false;
  selectedDemoBlocks(tr).forEach(pos => {
    const node = tr.doc.nodeAt(pos); if (!node || (node.type === type && (level === 0 || node.attrs.level === level))) return;
    const parent = tr.doc.resolve(pos); const index = parent.index();
    if (!parent.parent.canReplaceWith(index, index + 1, type)) return;
    tr.setNodeMarkup(pos, type, { ...node.attrs, ...(level ? { level } : {}) }); changed = true;
  });
  return changed;
}

// The picker is the only supported image insertion path in this local demo.
// This is not a security boundary or a production HTML ingestion pipeline.
const DemoLocalImage = Image.extend({
  parseHTML() { return []; },
  addInputRules() { return []; },
  addNodeView() { return ({ node, editor, getPos }) => demoImageNodeView(node, editor, getPos); },
  addAttributes() { return { ...this.parent?.(), src: { default: null, renderHTML: attrs => demoImageDataUrlAllowed(attrs.src) ? { src: attrs.src } : {} }, demoCropOriginalSrc: { default: null, renderHTML: () => ({}) }, demoImageAlign: { default: null, renderHTML: attrs => attrs.demoImageAlign == null ? {} : { 'data-demo-image-align': demoImageAlignment(attrs.demoImageAlign) } }, demoFloatPosition: { default: null, renderHTML: attrs => isDemoFloatingPosition(attrs.demoFloatPosition) ? { 'data-demo-float-x': String(attrs.demoFloatPosition.x), 'data-demo-float-y': String(attrs.demoFloatPosition.y) } : {} } }; },
}).configure({ allowBase64: true, resize: false });

/** In-memory illustration only; not a security validator or production import format. */
export const demoLetterExtensions = [
  StarterKit.configure({ link: false, horizontalRule: { HTMLAttributes: { 'aria-label': 'خط افقی' } }, dropcursor: { color: false, width: 2, class: 'letter-drop-marker' } }), DemoInlineReferenceMark, DemoBookmarkLink, TextStyle, FontSize, FontFamily, Color,
  Highlight.configure({ multicolor: true }), Subscript.extend({ excludes: 'superscript' }), Superscript.extend({ excludes: 'subscript' }),
  Extension.create({ name: 'demoSearchHighlight', addProseMirrorPlugins: () => [demoSearchHighlightPlugin()] }),
  DemoParagraphFormat, DemoListFormatting, DemoPageBreak, DemoWordTableOfContents, DemoBookmark, TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit.configure({ table: { resizable: false, renderWrapper: true, cellMinWidth: 80, View: DemoTableView } }), DemoCellFormatting, DemoTableColumnResize, DemoTableRowResize, DemoTableDrag, DemoTableQuickInsert, DemoLocalImage,
];
export const demoLetterSchema = () => getSchema(demoLetterExtensions);
export const demoLetterDocumentFromText = (text: string): JSONContent => ({ type: 'doc', content: text.split('\n').map(line => ({ type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}) })) });
