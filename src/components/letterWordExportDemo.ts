import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun, type IRunOptions } from 'docx';

const heading = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 } as const;
const alignments = { right: AlignmentType.RIGHT, left: AlignmentType.LEFT, center: AlignmentType.CENTER, justify: AlignmentType.JUSTIFIED } as const;
export const DEMO_WORD_BASE_WARNING = 'صفحه‌آرایی، حاشیه‌ها، سربرگ، پابرگ و شماره صفحه در این خروجی منتقل نمی‌شوند؛ فایل امضا یا اعتبار رسمی ندارد.';

/** Remove XML-invalid code points, without interpreting text as HTML or XML. */
function safeXmlText(text: string, warnings: Set<string>): string {
  const result = Array.from(text).filter(character => {
    const value = character.codePointAt(0)!;
    return value === 9 || value === 10 || value === 13 || (value >= 32 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) && value !== 0xfffe && value !== 0xffff);
  }).join('');
  if (result !== text) warnings.add('نویسه‌های نامعتبر XML از متن خروجی حذف شدند.');
  return result;
}
function runsFor(block: ProseMirrorNode, warnings: Set<string>, prefix = ''): TextRun[] {
  const rtl = block.attrs.demoDirection !== 'ltr';
  const runs = prefix ? [new TextRun({ text: prefix, rightToLeft: rtl })] : [];
  block.forEach(child => {
    if (child.type.name === 'hardBreak') { runs.push(new TextRun({ break: 1 })); return; }
    if (!child.isText) { warnings.add('اشیای درون متن به فایل منتقل نمی‌شوند.'); return; }
    const options: IRunOptions & { text: string } = { text: safeXmlText(child.text ?? '', warnings), rightToLeft: rtl };
    // Options are constructed locally; only a small, explicit subset is exported.
    const style: Record<string, unknown> = { ...options };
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
          else if (size) warnings.add('بعضی اندازه‌های قلم قابل تبدیل نیستند.');
          if (['Vazirmatn', 'Tahoma', 'Arial', 'Georgia'].includes(font)) style.font = font;
          else if (font) warnings.add('بعضی قلم‌ها قابل تبدیل نیستند.');
          break;
        }
        case 'highlight': warnings.add('رنگ برجسته‌سازی در خروجی حفظ نمی‌شود.'); break;
        default: warnings.add('بعضی قالب‌های متن در خروجی حفظ نمی‌شوند.');
      }
    });
    runs.push(new TextRun(style as IRunOptions));
  });
  return runs;
}
function paragraphFor(block: ProseMirrorNode, warnings: Set<string>, prefix = ''): Paragraph {
  if (block.attrs.demoLineHeight || block.attrs.demoSpaceBefore || block.attrs.demoSpaceAfter) warnings.add('فاصله خطوط و فاصله پیش و پس بند حفظ نمی‌شوند.');
  const level = block.type.name === 'heading' && [1, 2, 3].includes(block.attrs.level) ? heading[block.attrs.level as 1 | 2 | 3] : undefined;
  if (block.type.name === 'heading' && !level) warnings.add('بعضی سبک‌های عنوان به متن عادی تبدیل می‌شوند.');
  const alignment = alignments[block.attrs.textAlign as keyof typeof alignments];
  return new Paragraph({ children: runsFor(block, warnings, prefix), heading: level, bidirectional: block.attrs.demoDirection !== 'ltr', alignment });
}
/** Local, deliberately partial conversion. Lists and tables are flattened and reported. */
export function createDemoWordDocument(doc: ProseMirrorNode): { document: Document; warnings: string[] } {
  const warnings = new Set<string>([DEMO_WORD_BASE_WARNING]);
  const paragraphs: Paragraph[] = [];
  doc.descendants(node => { if (node.type.name === 'image') warnings.add('تصاویر در فایل Word وارد نمی‌شوند.'); });
  const visit = (node: ProseMirrorNode, prefix = '') => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') { paragraphs.push(paragraphFor(node, warnings, prefix)); return; }
    if (node.type.name === 'image') return;
    if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
      warnings.add('فهرست‌ها به بندهای متنی تبدیل می‌شوند و شماره‌گذاری خودکار و سطح‌بندی دقیق حفظ نمی‌شود.');
      let index = Number.isInteger(node.attrs.start) && node.attrs.start > 0 ? node.attrs.start : 1;
      node.forEach(item => {
        let first = true;
        item.forEach(child => { const itemPrefix = first ? (node.type.name === 'orderedList' ? `${index}. ` : '• ') : ''; first = false; visit(child, itemPrefix); });
        index++;
      });
      return;
    }
    if (node.type.name === 'table') {
      warnings.add('جدول به متن ردیفی تبدیل می‌شود؛ ساختار، ادغام و قالب خانه‌ها حفظ نمی‌شوند.');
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
  doc.forEach(node => visit(node));
  if (!paragraphs.length) paragraphs.push(new Paragraph(''));
  return { document: new Document({ sections: [{ children: paragraphs }] }), warnings: [...warnings] };
}
export async function makeDemoWordBlob(doc: ProseMirrorNode): Promise<{ blob: Blob; warnings: string[] }> {
  const { document, warnings } = createDemoWordDocument(doc);
  return { blob: await Packer.toBlob(document), warnings };
}
