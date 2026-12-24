import { cssHighlightToWord, isDemoPastelHighlight } from './letterWordHighlight';
import { DEMO_FONT_NOTICE, DEMO_LETTER_TEMPLATE, demoCopyDisplayParts } from '../sim/letterTemplateDemo';
import { demoLetterIdentifier } from '../sim/letterIdentifierDemo';
import { demoSenderDisplay } from '../sim/letterSenderDemo';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TableMap } from '@tiptap/pm/tables';
import { AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, HeightRule, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType, ImageRun, Bookmark, InternalHyperlink, LevelFormat, LevelSuffix, LineRuleType, PageNumber, PageOrientation, PageBreak, Packer, Paragraph, Table, TableOfContents, TableCell, TableRow, TableLayoutType, TextRun, VerticalAlignTable, WidthType, type IRunOptions, type ISpacingProperties, type NumberingDefinition, type ParagraphChild } from 'docx';
import { demoWordBookmarkNames, validBookmarkId, validDemoBookmarkName } from './letterBookmark';
import { demoImageAlignment } from './letterImageAlignment';
import { validDemoCellEdges } from './letterTableBorders';
import { DEMO_CELL_BACKGROUNDS, DEMO_CELL_BORDER_COLORS, DEMO_LINE_HEIGHTS, DEMO_PARAGRAPH_SPACING } from './letterEditorSchema';
import { demoWordImageSize, demoWordRaster } from './letterWordImageDemo';
import { demoFloatingWordOffsets, isDemoFloatingPosition } from './letterFloatingImageGeometry';
import { demoPageDimensions, normalizeDemoPageLayout } from '../sim/letterPageLayoutDemo';

const heading = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 } as const;
const alignments = { right: AlignmentType.RIGHT, left: AlignmentType.LEFT, center: AlignmentType.CENTER, justify: AlignmentType.JUSTIFIED } as const;
export const DEMO_WORD_BASE_WARNING = 'شماره صفحه اضافه نمی‌شود؛ صفحه‌بندی Word و جای سربرگ و پانوشت ممکن است با پیش‌نمایش شماتیک تفاوت کند. فایل امضا یا اعتبار رسمی ندارد.';
export const DEMO_WORD_PAGE_FIELD_WARNING = 'شماره صفحه میدان پویای Word است و نمایش آن به صفحه‌بندی و به‌روزرسانی میدان‌ها در برنامه مقصد وابسته است؛ ارقام ممکن است فارسی نباشند و چیدمان با پیش‌نمایش فرق کند. فایل امضا یا اعتبار رسمی ندارد.';

type WordLinkContext = { anchors: ReadonlyMap<string, string>; exportedLinks: Set<number> };

/** Remove XML-invalid code points, without interpreting text as HTML or XML. */
function safeXmlText(text: string, warnings: Set<string>): string {
  const result = Array.from(text).filter(character => {
    const value = character.codePointAt(0)!;
    return value === 9 || value === 10 || value === 13 || (value >= 32 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) && value !== 0xfffe && value !== 0xffff);
  }).join('');
  if (result !== text) warnings.add('نویسه‌های نامعتبر XML از متن خروجی حذف شدند.');
  return result;
}
function runsFor(block: ProseMirrorNode, warnings: Set<string>, prefix = '', header = false, bookmarkNames?: ReadonlyMap<number, string>, blockPos?: number, exportedBookmarks?: Set<number>, links?: WordLinkContext): ParagraphChild[] {
  const rtl = block.attrs.demoDirection !== 'ltr';
  const runs: ParagraphChild[] = prefix ? [new TextRun({ text: prefix, rightToLeft: rtl })] : [];
  block.forEach((child, offset) => {
    if (child.type.name === 'demoBookmark') {
      const name = blockPos === undefined ? undefined : bookmarkNames?.get(blockPos + 1 + offset);
      if (name && blockPos !== undefined) { runs.push(new Bookmark({ id: name, children: [] })); exportedBookmarks?.add(blockPos + 1 + offset); }
      return;
    }
    if (child.type.name === 'hardBreak') { runs.push(new TextRun({ break: 1 })); return; }
    if (!child.isText) { warnings.add('اشیای درون متن به فایل منتقل نمی‌شوند.'); return; }
    const options: IRunOptions & { text: string } = { text: safeXmlText(child.text ?? '', warnings), rightToLeft: rtl };
    // Options are constructed locally; only a small, explicit subset is exported.
    const style: Record<string, unknown> = { ...options, ...(header ? { bold: true, boldComplexScript: true } : {}) };
    child.marks.forEach(mark => {
      switch (mark.type.name) {
        case 'bold': style.bold = true; style.boldComplexScript = true; break;
        case 'italic': style.italics = true; style.italicsComplexScript = true; break;
        case 'underline': style.underline = {}; break;
        case 'strike': style.strike = true; break;
        case 'subscript': style.subScript = true; break;
        case 'superscript': style.superScript = true; break;
        case 'textStyle': {
          const color = mark.attrs.color, size = mark.attrs.fontSize, font = mark.attrs.fontFamily;
          if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) style.color = color.slice(1);
          else if (color) warnings.add('بعضی رنگ‌های متن قابل تبدیل نیستند.');
          if (typeof size === 'string' && /^\d{1,2}px$/.test(size) && Number.parseInt(size, 10) >= 8 && Number.parseInt(size, 10) <= 96) { style.size = Math.round(Number.parseInt(size, 10) * 1.5); style.sizeComplexScript = style.size; }
          else if (typeof size === 'string' && /^(?:\d{1,2})(?:\.5)?pt$/.test(size) && Number.parseFloat(size) >= 6 && Number.parseFloat(size) <= 72) { style.size = Number.parseFloat(size) * 2; style.sizeComplexScript = style.size; }
          else if (size) warnings.add('بعضی اندازه‌های قلم قابل تبدیل نیستند.');
          if (['B Mitra', 'Vazirmatn', 'Tahoma', 'Arial', 'Georgia'].includes(font)) style.font = font;
          else if (font) warnings.add('بعضی قلم‌ها قابل تبدیل نیستند.');
          break;
        }
        case 'demoBookmarkLink': break;
        case 'demoInlineReference': warnings.add('اتصال شماره نامه در Word منتقل نمی‌شود؛ شماره فقط به‌صورت متن است.'); break;
        case 'highlight': { const color = cssHighlightToWord(mark.attrs.color); if (color) style.highlight = color; else if (isDemoPastelHighlight(mark.attrs.color)) { style.shading = { type: 'clear', fill: mark.attrs.color.slice(1).toUpperCase() }; warnings.add('رنگ ملایم برجسته‌سازی به‌صورت سایه متن در Word منتقل می‌شود و ممکن است متفاوت نمایش داده شود.'); } else warnings.add('بعضی رنگ‌های برجسته‌سازی در Word پشتیبانی نمی‌شوند و منتقل نشدند.'); break; }
        default: warnings.add('بعضی قالب‌های متن در خروجی حفظ نمی‌شوند.');
      }
    });
    const textRun = new TextRun(style as IRunOptions);
    const link = child.marks.find(mark => mark.type.name === 'demoBookmarkLink');
    const anchor = link && links?.anchors.get(link.attrs.targetId);
    if (anchor && blockPos !== undefined) {
      runs.push(new InternalHyperlink({ anchor, children: [textRun] }));
      links?.exportedLinks.add(blockPos + 1 + offset);
    } else runs.push(textRun);
  });
  return runs;
}
/** Approximate CSS px at 96 dpi as twips, and line-height multiples as 240ths. */
export function demoWordParagraphSpacing(attrs: Record<string, unknown>): { spacing?: ISpacingProperties; approximate: boolean; invalid: boolean } {
  const valid = (value: unknown, values: readonly string[]) => typeof value === 'string' && values.includes(value);
  const provided = (value: unknown) => value !== null && value !== undefined;
  const beforeValue = attrs.demoSpaceBefore, afterValue = attrs.demoSpaceAfter, lineValue = attrs.demoLineHeight;
  const before = valid(beforeValue, DEMO_PARAGRAPH_SPACING) ? Number.parseInt(beforeValue as string, 10) * 15 : undefined;
  const after = valid(afterValue, DEMO_PARAGRAPH_SPACING) ? Number.parseInt(afterValue as string, 10) * 15 : undefined;
  const line = valid(lineValue, DEMO_LINE_HEIGHTS) ? Math.round(Number(lineValue) * 240) : undefined;
  const invalid = (provided(beforeValue) && before === undefined) || (provided(afterValue) && after === undefined) || (provided(lineValue) && line === undefined);
  const approximate = before !== undefined || after !== undefined || line !== undefined;
  return { invalid, approximate, ...(approximate ? { spacing: {
    ...(before !== undefined ? { before, beforeAutoSpacing: false } : {}),
    ...(after !== undefined ? { after, afterAutoSpacing: false } : {}),
    ...(line !== undefined ? { line, lineRule: LineRuleType.AUTO } : {}),
  } } : {}) };
}
function paragraphFor(block: ProseMirrorNode, warnings: Set<string>, prefix = '', header = false, numbering?: { reference: string; level: number }, bookmarkNames?: ReadonlyMap<number, string>, blockPos?: number, exportedBookmarks?: Set<number>, links?: WordLinkContext): Paragraph {
  const { spacing, approximate, invalid } = demoWordParagraphSpacing(block.attrs);
  if (approximate) warnings.add('فاصله خطوط و فاصله بند در Word تقریبی است و ممکن است متفاوت نمایش داده شود.');
  if (invalid) warnings.add('بعضی تنظیمات نامعتبر فاصله به Word منتقل نمی‌شوند.');
  const level = block.type.name === 'heading' && [1, 2, 3].includes(block.attrs.level) ? heading[block.attrs.level as 1 | 2 | 3] : undefined;
  if (block.type.name === 'heading' && !level) warnings.add('بعضی سبک‌های عنوان به متن عادی تبدیل می‌شوند.');
  const alignment = alignments[block.attrs.textAlign as keyof typeof alignments];
  return new Paragraph({ children: runsFor(block, warnings, prefix, header, bookmarkNames, blockPos, exportedBookmarks, links), heading: level, numbering, spacing, bidirectional: block.attrs.demoDirection !== 'ltr', alignment });
}
function wordHorizontalRule(warnings: Set<string>): Paragraph {
  warnings.add('ظاهر خط افقی و فاصلهٔ آن در Word ممکن است با پیش‌نمایش متفاوت باشد.');
  const border = { style: BorderStyle.SINGLE, size: 6, color: '94a3b8' };
  return new Paragraph({ border: { bottom: border, between: border }, spacing: { before: 80, after: 80 }, bidirectional: true });
}
const borderSizes = { thin: 6, medium: 12, thick: 18 } as const;
const borderStyles = { solid: BorderStyle.SINGLE, dashed: BorderStyle.DASHED, dotted: BorderStyle.DOTTED } as const;
const cellVertical = { top: VerticalAlignTable.TOP, middle: VerticalAlignTable.CENTER, bottom: VerticalAlignTable.BOTTOM } as const;
const ownKey = (obj: object, key: unknown): key is string => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
/** Only rectangular, bounded tables with supported blocks are mapped to Word. */
function isExportableTable(table: ProseMirrorNode): boolean {
  if (!table.childCount || table.childCount > 100 || !table.child(0).childCount) return false;
  let valid = true, totalCells = 0;
  const coverage = Array.from({ length: table.childCount }, () => 0);
  table.forEach((row, _offset, rowIndex) => {
    if (row.type.name !== 'tableRow') valid = false;
    row.forEach(cell => {
      totalCells++;
      const { colspan, rowspan } = cell.attrs;
      if (!['tableCell', 'tableHeader'].includes(cell.type.name) || !Number.isSafeInteger(colspan) || colspan < 1 || colspan > 100 || !Number.isSafeInteger(rowspan) || rowspan < 1 || rowspan > 100 || rowIndex + rowspan > table.childCount) valid = false;
      else for (let target = rowIndex; target < rowIndex + rowspan; target++) { coverage[target] += colspan; if (coverage[target] > 100) valid = false; }
      cell.forEach(block => {
        if (['paragraph', 'heading', 'image', 'horizontalRule'].includes(block.type.name)) return;
        if ((block.type.name === 'bulletList' || block.type.name === 'orderedList') && supportedCellList(block)) return;
        valid = false;
      });
    });
  });
  if (!valid || totalCells > 10000) return false;
  try {
    const map = TableMap.get(table);
    return map.width > 0 && map.width <= 100 && map.height === table.childCount && !map.problems?.length && map.map.every(position => position > 0);
  } catch { return false; }
}
function makeWordTable(table: ProseMirrorNode, tablePos: number, warnings: Set<string>, usablePageWidth: number, bookmarkNames: ReadonlyMap<number, string>, exportedBookmarks: Set<number>, links: WordLinkContext | undefined, imageParagraph: (image: ProseMirrorNode, maxWidth: number) => Paragraph | null, listParagraphs: (list: ProseMirrorNode, listPos: number, header: boolean, maxWidth: number, imageParagraph: (image: ProseMirrorNode, maxWidth: number) => Paragraph | null) => Paragraph[]): Table {
  const map = TableMap.get(table), gridColumns = map.width;
  // A resized table has complete logical-column widths in its first row. Fit an
  // oversized table to the printable page, preserving the relative proportions.
  const firstRowWidths: number[] = [];
  table.firstChild?.forEach(cell => {
    const widths = cell.attrs.colwidth;
    if (!Array.isArray(widths) || widths.length !== cell.attrs.colspan || widths.some((n: unknown) => typeof n !== 'number' || !Number.isFinite(n) || n < 1 || n > 1000)) { firstRowWidths.length = 0; firstRowWidths.push(NaN); return; }
    firstRowWidths.push(...widths);
  });
  const custom = firstRowWidths.length === gridColumns && firstRowWidths.every(Number.isFinite);
  const totalWidth = firstRowWidths.reduce((sum, n) => sum + n, 0);
  const scale = custom && totalWidth > usablePageWidth ? usablePageWidth / totalWidth : 1;
  const columnWidths = custom ? firstRowWidths.map(n => Math.max(1, Math.round(n * scale * 15))) : null;
  warnings.add('عرض ستون‌های جدول و نقش عنوان خانه‌ها ممکن است در Word دقیقاً حفظ نشود.');
  const rows: TableRow[] = [];
  table.forEach((row, rowOffset, rowIndex) => {
    const cells: TableCell[] = [];
    let fullHeader = row.childCount > 0;
    row.forEach((cell, cellOffset) => {
      const rect = columnWidths ? map.findCell(rowOffset + 1 + cellOffset) : null;
      const cellWidth = rect && columnWidths ? columnWidths.slice(rect.left, rect.right).reduce((sum, n) => sum + n, 0) : null;
      const isHeader = cell.type.name === 'tableHeader'; fullHeader &&= isHeader;
      const background = cell.attrs.demoCellBackground;
      const fill = ownKey(DEMO_CELL_BACKGROUNDS, background) ? DEMO_CELL_BACKGROUNDS[background as keyof typeof DEMO_CELL_BACKGROUNDS].slice(1) : isHeader ? 'f1f5f9' : undefined;
      const vertical = cell.attrs.demoCellVerticalAlign;
      const verticalAlign = ownKey(cellVertical, vertical) ? cellVertical[vertical as keyof typeof cellVertical] : undefined;
      const borderName = cell.attrs.demoCellBorder;
      const size = ownKey(borderSizes, borderName) ? borderSizes[borderName as keyof typeof borderSizes] : undefined;
      const borderColor = cell.attrs.demoCellBorderColor, borderStyle = cell.attrs.demoCellBorderStyle;
      const color = ownKey(DEMO_CELL_BORDER_COLORS, borderColor) ? DEMO_CELL_BORDER_COLORS[borderColor as keyof typeof DEMO_CELL_BORDER_COLORS].slice(1) : '94a3b8';
      const style = ownKey(borderStyles, borderStyle) ? borderStyles[borderStyle as keyof typeof borderStyles] : BorderStyle.SINGLE;
      const border = size || ownKey(DEMO_CELL_BORDER_COLORS, borderColor) || ownKey(borderStyles, borderStyle) ? { style, size: size ?? 6, color } : undefined;
      const edges = cell.attrs.demoCellEdges;
      const shown = border ?? { style: BorderStyle.SINGLE, size: 6, color: '94a3b8' };
      const hidden = { style: BorderStyle.NIL };
      const borders = validDemoCellEdges(edges) ? { top: edges[0] === '1' ? shown : hidden, right: edges[1] === '1' ? shown : hidden, bottom: edges[2] === '1' ? shown : hidden, left: edges[3] === '1' ? shown : hidden } : border ? { top: border, bottom: border, left: border, right: border } : undefined;
      if (borders) warnings.add('ظاهر مرز مشترک خانه‌ها در Word ممکن است با ویرایشگر متفاوت باشد.');
      const children: Paragraph[] = [];
      const maxWidth = Math.max(1, Math.floor((cellWidth === null ? usablePageWidth * cell.attrs.colspan / gridColumns : cellWidth / 15) - 12));
      cell.forEach((block, blockOffset) => {
        const blockPos = tablePos + 3 + rowOffset + cellOffset + blockOffset;
        if (block.type.name === 'horizontalRule') children.push(wordHorizontalRule(warnings));
        else if (block.type.name === 'image') {
          // Approximate the width available inside the cell, leaving room for Word's padding.
          const rendered = imageParagraph(block, maxWidth);
          if (rendered) children.push(rendered);
        } else if (block.type.name === 'bulletList' || block.type.name === 'orderedList') listParagraphs(block, blockPos, isHeader, maxWidth, imageParagraph).forEach(paragraph => children.push(paragraph));
        else children.push(paragraphFor(block, warnings, '', isHeader, undefined, bookmarkNames, blockPos, exportedBookmarks, links));
      });
      if (!children.length) children.push(new Paragraph(''));
      cells.push(new TableCell({ children, columnSpan: cell.attrs.colspan, rowSpan: cell.attrs.rowspan, ...(cellWidth === null ? {} : { width: { size: cellWidth, type: WidthType.DXA } }), ...(fill ? { shading: { fill } } : {}), verticalAlign, ...(borders ? { borders } : {}) }));
    });
    const height = row.attrs.demoRowHeight;
    rows.push(new TableRow({ children: cells, tableHeader: rowIndex === 0 && fullHeader, ...(Number.isInteger(height) && height >= 24 && height <= 1000 ? { height: { value: height * 15, rule: HeightRule.ATLEAST } } : {}) }));
  });
  return new Table({ rows, visuallyRightToLeft: true, ...(columnWidths ? { columnWidths, layout: TableLayoutType.FIXED, width: { size: columnWidths.reduce((sum, n) => sum + n, 0), type: WidthType.DXA } } : { width: { size: 100, type: WidthType.PERCENTAGE } }) });
}
const bulletSymbols = { disc: '•', circle: '○', square: '▪' } as const;
/** Limit nested traversal and reject structures whose content we cannot preserve here. */
function supportedCellList(list: ProseMirrorNode, depth = 0, budget = { count: 0 }): boolean {
  if (depth > 8 || !['bulletList', 'orderedList'].includes(list.type.name) || !list.childCount) return false;
  let valid = true;
  list.forEach(item => {
    if (item.type.name !== 'listItem' || !item.childCount || item.child(0).type.name !== 'paragraph') { valid = false; return; }
    item.forEach(block => {
      if (++budget.count > 10000) { valid = false; return; }
      if (['paragraph', 'heading', 'image'].includes(block.type.name)) return;
      if (['bulletList', 'orderedList'].includes(block.type.name) && supportedCellList(block, depth + 1, budget)) return;
      valid = false;
    });
  });
  return valid;
}
/** Restrict automatic numbering to flat items and styles we can represent honestly. */
function simpleListStyle(list: ProseMirrorNode): { format: typeof LevelFormat.BULLET | typeof LevelFormat.DECIMAL | typeof LevelFormat.LOWER_LETTER; text: string; start: number } | null {
  if (!list.childCount) return null;
  let simple = true;
  list.forEach(item => { if (item.type.name !== 'listItem' || item.childCount !== 1 || item.child(0).type.name !== 'paragraph') simple = false; });
  if (!simple) return null;
  if (list.type.name === 'bulletList') {
    const style = list.attrs.demoListStyle ?? 'disc';
    return ownKey(bulletSymbols, style) ? { format: LevelFormat.BULLET, text: bulletSymbols[style as keyof typeof bulletSymbols], start: 1 } : null;
  }
  const start = list.attrs.start ?? 1;
  if (!Number.isSafeInteger(start) || start < 0 || start > 2147483647) return null;
  const style = list.attrs.demoListStyle ?? (list.attrs.type === 'a' ? 'lower-alpha' : list.attrs.type === null || list.attrs.type === '1' ? 'decimal' : null);
  if (style === 'decimal') return { format: LevelFormat.DECIMAL, text: '%1.', start };
  if (style === 'lower-alpha') return { format: LevelFormat.LOWER_LETTER, text: '%1.', start };
  return null;
}
function fallbackListPrefix(list: ProseMirrorNode, index: number): string {
  if (list.type.name === 'bulletList') {
    const style = list.attrs.demoListStyle;
    return `${ownKey(bulletSymbols, style) ? bulletSymbols[style as keyof typeof bulletSymbols] : '•'} `;
  }
  if (list.attrs.demoListStyle === 'persian') return `${new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(index)}. `;
  if ((list.attrs.demoListStyle === 'lower-alpha' || (!list.attrs.demoListStyle && list.attrs.type === 'a')) && index > 0 && index <= 2147483647) {
    let value = index, result = '';
    while (value > 0) { value--; result = String.fromCharCode(97 + value % 26) + result; value = Math.floor(value / 26); }
    return `${result}. `;
  }

  return `${index}. `;
}
/** Local, deliberately partial conversion. Unsupported lists/tables are reported. */
export function createDemoWordDocument(doc: ProseMirrorNode, pageLayout?: unknown, identifier?: { id: string; preparedAt: string }, cc = '', sender = ''): { document: Document; warnings: string[] } {
  // First determine which markers actually survive conversion, including table fallbacks.
  // This prevents generating an apparently valid link to a missing Word bookmark.
  let hasLinks = false;
  doc.descendants(node => { if (node.isText && node.marks.some(mark => mark.type.name === 'demoBookmarkLink')) hasLinks = true; });
  if (!hasLinks) return buildDemoWordDocument(doc, pageLayout, identifier, cc, sender);
  const preflight = buildDemoWordDocument(doc, pageLayout, identifier, cc, sender);
  const names = demoWordBookmarkNames(doc), anchors = new Map<string, string>();
  const candidates = new Map<string, { count: number; pos: number; valid: boolean }>();
  doc.descendants((node, pos) => {
    if (node.type.name !== 'demoBookmark' || !validBookmarkId(node.attrs.bookmarkId)) return;
    const id = node.attrs.bookmarkId, previous = candidates.get(id);
    candidates.set(id, { count: (previous?.count ?? 0) + 1, pos, valid: validDemoBookmarkName(node.attrs.name) });
  });
  candidates.forEach((candidate, id) => {
    const name = candidate.count === 1 && candidate.valid && preflight.exportedBookmarks.has(candidate.pos) ? names.get(candidate.pos) : undefined;
    if (name) anchors.set(id, name);
  });
  return buildDemoWordDocument(doc, pageLayout, identifier, cc, sender, { anchors, exportedLinks: new Set() });
}
function buildDemoWordDocument(doc: ProseMirrorNode, pageLayout?: unknown, identifier?: { id: string; preparedAt: string }, cc = '', sender = '', links?: WordLinkContext): { document: Document; warnings: string[]; exportedBookmarks: Set<number> } {
  const layout = normalizeDemoPageLayout(pageLayout);
  const warnings = new Set<string>([layout.showPageNumber ? DEMO_WORD_PAGE_FIELD_WARNING : DEMO_WORD_BASE_WARNING]);
  const paragraphs: (Paragraph | Table | TableOfContents)[] = [];
  const numbering: NumberingDefinition[] = [];
  let totalImages = 0, exportedImages = 0, totalBookmarks = 0, hasWordToc = false;
  const allLinkPositions = new Set<number>();
  const bookmarkNames = demoWordBookmarkNames(doc), exportedBookmarks = new Set<number>();
  doc.descendants((node, pos) => {
    if (node.type.name === 'image') totalImages++;
    if (node.type.name === 'demoBookmark') totalBookmarks++;
    if (node.isText && node.marks.some(mark => mark.type.name === 'demoBookmarkLink')) allLinkPositions.add(pos);
    if (node.type.name === 'demoWordTableOfContents' && doc.resolve(pos).depth !== 0) warnings.add('فهرست پویای Word خارج از بدنهٔ اصلی منتقل نمی‌شود.');
    if (node.type.name === 'demoPageBreak' && doc.resolve(pos).depth !== 0) warnings.add('شکست صفحه خارج از بدنه اصلی به Word منتقل نمی‌شود.');
  });
  if (bookmarkNames.size) warnings.add('نشانه‌های منتقل‌شده با نام‌های تولیدشدهٔ LetterMark_1، LetterMark_2 و غیره در Word قرار می‌گیرند؛ نام اصلی منتقل نمی‌شود و شماره‌ها با تغییر ترتیب نشانه‌ها ممکن است عوض شوند.');
  const imageParagraph = (node: ProseMirrorNode, maxWidth = 480, allowFloat = false): Paragraph | null => {
    const image = demoWordRaster(node.attrs.src);
    if (!image) {
      warnings.add('تصویر WebP یا تصویر نامعتبر یا پشتیبانی‌نشده در Word وارد نمی‌شود.');
      return null;
    }
    const alt = typeof node.attrs.alt === 'string' ? safeXmlText(node.attrs.alt.slice(0, 120), warnings) : '';
    warnings.add('اندازه یا جهت تصاویر ممکن است در Word متفاوت نمایش داده شود.');
    warnings.add('فراداده تصویر اصلی، از جمله اطلاعات احتمالی مکان، در فایل Word باقی می‌ماند.');
    const size = demoWordImageSize(image, node.attrs.width, maxWidth);
    const position = node.attrs.demoFloatPosition;
    const offsets = allowFloat && isDemoFloatingPosition(position) ? demoFloatingWordOffsets(layout, position, size.width, size.height) : null;
    if (position != null && !offsets) warnings.add('موقعیت شناور نامعتبر یا در این محل پشتیبانی‌نشده است؛ تصویر در جریان متن قرار گرفت.');
    if (offsets) warnings.add('تصویر شناور نسبت به برگهٔ محل لنگر در Word جای‌گذاری می‌شود؛ با تغییر صفحه‌بندی یا در برنامه‌های مختلف ممکن است جابه‌جا شود و روی متن قرار بگیرد.');
    return new Paragraph({ bidirectional: true, alignment: offsets ? AlignmentType.RIGHT : alignments[demoImageAlignment(node.attrs.demoImageAlign)], ...(offsets ? { spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT } } : {}), children: [new ImageRun({ type: image.type, data: image.data, transformation: offsets ? { width: offsets.widthPx, height: offsets.heightPx } : size, ...(offsets ? { floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: offsets.x }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: offsets.y }, wrap: { type: TextWrappingType.NONE }, behindDocument: false, layoutInCell: false } } : {}), altText: { name: 'تصویر نامه نمونه', description: alt } })] });
  };
  const listParagraphs = (list: ProseMirrorNode, listPos: number, header = false): Paragraph[] => {
    const listStyle = simpleListStyle(list);
    if (!listStyle) throw new Error('unsupported list');
    warnings.add('ظاهر نشانه و تورفتگی فهرست در Word ممکن است با ویرایشگر متفاوت باشد.');
    const reference = `demo-list-${numbering.length + 1}`;
    numbering.push({ reference, levels: [{ level: 0, ...listStyle, alignment: AlignmentType.RIGHT, suffix: LevelSuffix.SPACE, style: { paragraph: { indent: { start: 720, hanging: 360 } } } }] });
    const result: Paragraph[] = [];
    list.forEach((item, itemOffset) => result.push(paragraphFor(item.child(0), warnings, '', header, { reference, level: 0 }, bookmarkNames, listPos + 2 + itemOffset, exportedBookmarks, links)));
    return result;
  };
  const cellListParagraphs = (list: ProseMirrorNode, listPos: number, header: boolean, maxWidth: number, renderImage: (image: ProseMirrorNode, maxWidth: number) => Paragraph | null): Paragraph[] => {
    if (simpleListStyle(list)) return listParagraphs(list, listPos, header);
    warnings.add('فهرست پیچیده یا شماره‌گذاری فارسی داخل جدول به بندهای متنی تبدیل می‌شود؛ سطح‌بندی و شماره‌گذاری خودکار Word حفظ نمی‌شود.');
    const result: Paragraph[] = [];
    const flatten = (current: ProseMirrorNode, currentPos: number, depth: number) => {
      let index = Number.isSafeInteger(current.attrs.start) && current.attrs.start >= 0 ? current.attrs.start : 1;
      current.forEach((item, itemOffset) => {
        let first = true;
        item.forEach((block, blockOffset) => {
          const blockPos = currentPos + 2 + itemOffset + blockOffset;
          if (block.type.name === 'paragraph' || block.type.name === 'heading') {
            const prefix = '\u2003'.repeat(depth) + (first ? fallbackListPrefix(current, index) : '\u2003');
            result.push(paragraphFor(block, warnings, prefix, header, undefined, bookmarkNames, blockPos, exportedBookmarks, links));
          } else if (block.type.name === 'image') {
            const rendered = renderImage(block, maxWidth); if (rendered) result.push(rendered);
          } else if (block.type.name === 'bulletList' || block.type.name === 'orderedList') flatten(block, blockPos, depth + 1);
          first = false;
        });
        index++;
      });
    };
    flatten(list, listPos, 0);
    return result;
  };
  const visit = (node: ProseMirrorNode, prefix = '', topLevel = false, blockPos?: number) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') { paragraphs.push(paragraphFor(node, warnings, prefix, false, undefined, bookmarkNames, blockPos, exportedBookmarks, links)); return; }
    if (node.type.name === 'horizontalRule') { paragraphs.push(wordHorizontalRule(warnings)); return; }
    if (node.type.name === 'demoWordTableOfContents') {
      if (topLevel) {
        hasWordToc = true;
        paragraphs.push(new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'فهرست مطالب', bold: true, boldComplexScript: true, rightToLeft: true })] }));
        paragraphs.push(new TableOfContents('فهرست مطالب', { headingStyleRange: '1-3', hyperlink: true, beginDirty: true, contentChildren: [new Paragraph({ bidirectional: true, children: [new TextRun({ text: 'برای نمایش فهرست و شماره صفحه، فهرست را در Word به‌روزرسانی کنید.', rightToLeft: true })] })] }));
        warnings.add('فهرست پویا به‌صورت میدان Word درج شده است؛ پس از بازکردن به‌روزرسانی فهرست را تأیید کنید یا Update Table را بزنید. شماره صفحه و پیوندها به برنامه مقصد وابسته‌اند؛ درخواست به‌روزرسانی ممکن است سایر میدان‌ها را هم به‌روزرسانی کند.');
      } else warnings.add('فهرست پویای Word خارج از بدنهٔ اصلی منتقل نمی‌شود.');
      return;
    }
    if (node.type.name === 'demoPageBreak') {
      if (topLevel) { paragraphs.push(new Paragraph({ children: [new PageBreak()] })); warnings.add('شکست صفحه دستی در Word اعمال می‌شود؛ پیش‌نمایش شماتیک صفحه‌بندی واقعی ندارد.'); }
      else warnings.add('شکست صفحه خارج از بدنه اصلی به Word منتقل نمی‌شود.');
      return;
    }
    if (node.type.name === 'image') {
      const rendered = imageParagraph(node, 480, topLevel);
      if (rendered) { paragraphs.push(rendered); exportedImages++; }
      return;
    }
    if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
      if (simpleListStyle(node) && blockPos !== undefined) { listParagraphs(node, blockPos).forEach(paragraph => paragraphs.push(paragraph)); return; }
      warnings.add('بخش‌هایی از فهرست پیچیده یا سبک پشتیبانی‌نشده (از جمله شماره‌گذاری فارسی) به متن تبدیل می‌شوند؛ سطح‌بندی و شماره‌گذاری خودکار ممکن است حفظ نشوند.');
      let index = Number.isSafeInteger(node.attrs.start) && node.attrs.start >= 0 ? node.attrs.start : 1;
      node.forEach((item, itemOffset) => {
        let first = true;
        item.forEach((child, childOffset) => { const itemPrefix = first ? fallbackListPrefix(node, index) : ''; first = false; visit(child, itemPrefix, false, blockPos === undefined ? undefined : blockPos + 2 + itemOffset + childOffset); });
        index++;
      });
      return;
    }
    if (node.type.name === 'table') {
      if (blockPos !== undefined && isExportableTable(node)) {
        const numberingCheckpoint = numbering.length, bookmarksCheckpoint = new Set(exportedBookmarks), linksCheckpoint = new Set(links?.exportedLinks);
        try {
          let tableImages = 0;
          const widthMm = demoPageDimensions(layout).width - layout.margins.left - layout.margins.right;
          const table = makeWordTable(node, blockPos, warnings, widthMm * 96 / 25.4, bookmarkNames, exportedBookmarks, links, (image, maxWidth) => {
            const rendered = imageParagraph(image, maxWidth); if (rendered) tableImages++; return rendered;
          }, cellListParagraphs);
          paragraphs.push(table); exportedImages += tableImages; return;
        } catch { numbering.length = numberingCheckpoint; exportedBookmarks.clear(); bookmarksCheckpoint.forEach(pos => exportedBookmarks.add(pos)); if (links) { links.exportedLinks.clear(); linksCheckpoint.forEach(pos => links.exportedLinks.add(pos)); } /* Fall back without losing text or under-reporting images. */ }
      }
      warnings.add('جدول پیچیده به متن ردیفی تبدیل می‌شود؛ ساختار، ادغام و قالب خانه‌ها حفظ نمی‌شوند.');
      node.forEach(row => {
        const cells: string[] = [];
        row.forEach(cell => cells.push(safeXmlText(cell.textBetween(0, cell.content.size, ' ', () => ''), warnings)));
        paragraphs.push(new Paragraph({ bidirectional: true, children: [new TextRun({ text: cells.join(' | '), rightToLeft: true })] }));
      });
      return;
    }
    warnings.add('بعضی ساختارهای سند به متن ساده تبدیل می‌شوند.');
    paragraphs.push(new Paragraph({ bidirectional: true, children: [new TextRun({ text: safeXmlText(node.textBetween(0, node.content.size, ' ', () => ''), warnings), rightToLeft: true })] }));
  };
  doc.forEach((node, offset) => visit(node, '', true, offset));
  if (links && [...allLinkPositions].some(pos => !links.exportedLinks.has(pos))) warnings.add('بعضی پیوندهای متن به نشانه در Word منتقل نمی‌شوند؛ مقصد نامعتبر یا ساختار پشتیبانی‌نشده است و متن حفظ می‌شود.');
  if (exportedImages < totalImages) warnings.add('برخی تصاویر در فایل Word وارد نمی‌شوند.');
  const missingBookmarkNames = [...bookmarkNames].filter(([pos]) => !exportedBookmarks.has(pos)).map(([, name]) => name);
  if (missingBookmarkNames.length) warnings.add(`نشانه‌های ${missingBookmarkNames.slice(0, 10).join('، ')}${missingBookmarkNames.length > 10 ? ' و موارد دیگر' : ''} به دلیل ساختار تبدیل‌نشده به Word منتقل نمی‌شوند.`);
  if (totalBookmarks > bookmarkNames.size) warnings.add('نشانه‌های با نام نامعتبر به Word منتقل نمی‌شوند.');
  if (!paragraphs.length) paragraphs.push(new Paragraph(''));
  if (sender.trim()) {
    const senderText = safeXmlText(demoSenderDisplay(sender), warnings).replace(/\r\n?/g, '\n');
    senderText.split('\n').forEach((line, index) => paragraphs.push(new Paragraph({
      bidirectional: true, alignment: AlignmentType.LEFT, spacing: { before: index === 0 ? 240 : 0, after: 0 },
      children: [new TextRun({ text: line, rightToLeft: true, bold: true, boldComplexScript: true, font: DEMO_LETTER_TEMPLATE.font, size: DEMO_LETTER_TEMPLATE.addressPt * 2, sizeComplexScript: DEMO_LETTER_TEMPLATE.addressPt * 2 })],
    })));
    const senderName = senderText.split('\n')[0].trim();
    if (senderName && doc.textBetween(0, doc.content.size, '\n').includes(senderName)) warnings.add('نام فرستنده در متن نامه نیز دیده شد؛ هر دو بدون حذف خودکار منتقل شدند. احتمال تکرار را بررسی کنید.');
  }
  const copyParts = demoCopyDisplayParts(safeXmlText(cc, warnings));
  if (cc.trim() && !copyParts) warnings.add('عنوان رونوشت بدون محتوای رونوشت در خروجی Word درج نشد؛ متن ذخیره‌شده تغییر نکرده است.');
  if (copyParts) {
    // Preserve manually written copy lines, including unusual or repeated headings.
    // Only split an initial heading to give it its own paragraph; do not edit the source.
    const { heading: headingText, content: rest } = copyParts;
    const paragraph = (text: string, first = false) => new Paragraph({
      bidirectional: true, alignment: AlignmentType.RIGHT,
      spacing: { before: first ? 240 : 0, after: 0 },
      children: [new TextRun({ text, rightToLeft: true, font: DEMO_LETTER_TEMPLATE.font, size: DEMO_LETTER_TEMPLATE.copyPt * 2, sizeComplexScript: DEMO_LETTER_TEMPLATE.copyPt * 2 })],
    });
    paragraphs.push(paragraph(headingText, true));
    rest.split('\n').forEach(line => paragraphs.push(paragraph(line)));
    if (/رونوشت\s*[:：]/u.test(doc.textBetween(0, doc.content.size, '\n')) || /رونوشت\s*[:：]/u.test(rest)) warnings.add('عنوان رونوشت در متن نامه یا خطوط رونوشت نیز دیده شد؛ متن‌ها بدون حذف خودکار منتقل شدند. برای جلوگیری از عنوان تکراری فایل را بازبینی کنید.');
  }
  if (identifier) {
    const id = demoLetterIdentifier(identifier.id);
    const time = new Date(identifier.preparedAt);
    if (id && Number.isFinite(time.getTime())) {
      paragraphs.push(new Paragraph({ bidirectional: true, spacing: { before: 240 }, children: [
        new TextRun({ text: `شناسه نامه فرضی: ${id}`, rightToLeft: true }),
        new TextRun({ text: ' · پیش‌نویس آزمایشی، فاقد امضای معتبر', rightToLeft: true }),
        new TextRun({ text: ' · زمان تهیه فایل (UTC): ', rightToLeft: true }),
        new TextRun({ text: time.toISOString(), rightToLeft: false }),
      ] }));
      warnings.add('شناسه فرضی فقط نامه جاری نمونه را مشخص می‌کند؛ زمان درج‌شده زمان تهیه فایل است نه چاپ، و متن چاپ‌شده ممکن است بعداً تغییر کند.');
    } else warnings.add('شناسه یا زمان تهیه معتبر نبود؛ شناسه در خروجی درج نشد.');
  }

  const mmToTwips = (mm: number) => Math.round(mm * 1440 / 25.4);
  const paper = layout.size === 'A5' ? { width: 148, height: 210 } : { width: 210, height: 297 };
  const lineParagraph = (text: string) => {
    const lines = safeXmlText(text, warnings).split(/\r\n?|\n/);
    const children: TextRun[] = [];
    lines.forEach((line, index) => { if (index) children.push(new TextRun({ break: 1 })); children.push(new TextRun({ text: line, rightToLeft: true })); });
    return new Paragraph({ children, bidirectional: true, alignment: AlignmentType.RIGHT });
  };
  const headers = layout.header ? { default: new Header({ children: [lineParagraph(layout.header)] }) } : undefined;
  const footerChildren: Paragraph[] = [];
  if (layout.footer) footerChildren.push(lineParagraph(layout.footer));
  if (layout.showPageNumber) footerChildren.push(new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: true, children: [new TextRun({ text: 'صفحه ', rightToLeft: true }), new TextRun({ children: [PageNumber.CURRENT], rightToLeft: true })] }));
  const footers = footerChildren.length ? { default: new Footer({ children: footerChildren }) } : undefined;
  warnings.add(DEMO_FONT_NOTICE);
  return { document: new Document({ styles: { default: { document: { run: { font: DEMO_LETTER_TEMPLATE.font, size: DEMO_LETTER_TEMPLATE.bodyPt * 2, sizeComplexScript: DEMO_LETTER_TEMPLATE.bodyPt * 2 } } } }, numbering: { config: numbering }, features: { updateFields: layout.showPageNumber || hasWordToc }, sections: [{
    properties: { page: { size: { width: mmToTwips(paper.width), height: mmToTwips(paper.height), orientation: layout.orientation === 'landscape' ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: {
      top: mmToTwips(layout.margins.top), right: mmToTwips(layout.margins.right), bottom: mmToTwips(layout.margins.bottom), left: mmToTwips(layout.margins.left),
      header: mmToTwips(Math.min(layout.margins.top / 2, 10)), footer: mmToTwips(Math.min(layout.margins.bottom / 2, 10)),
    } } }, headers, footers, children: paragraphs,
  }] }), warnings: [...warnings], exportedBookmarks };
}
export async function makeDemoWordBlob(doc: ProseMirrorNode, pageLayout?: unknown, identifier?: { id: string; preparedAt: string }, cc = '', sender = ''): Promise<{ blob: Blob; warnings: string[] }> {
  const { document, warnings } = createDemoWordDocument(doc, pageLayout, identifier, cc, sender);
  return { blob: await Packer.toBlob(document), warnings };
}
