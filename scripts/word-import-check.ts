import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { history, undo, redo } from '@tiptap/pm/history';
import { demoLetterSchema, demoLetterDocumentFromText } from '../src/components/letterEditorSchema';
import { importDemoWord } from '../src/components/letterDocxImportModel.ts';
import { applyDemoWordImport, canInsertDemoWord, containsDemoWordImportReferences } from '../src/components/letterWordImportCommands';
import { makeDemoWordBlob } from '../src/components/letterWordExportDemo.ts';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const types = `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
const wrap = (body: string) => `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`;
const zip = (body: string, contentTypes = types) => zipSync({ '[Content_Types].xml': strToU8(contentTypes), 'word/document.xml': strToU8(body), 'word/media/ignored': new Uint8Array(100) });
const para = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const source = wrap(`<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>عنوان</w:t></w:r></w:p><w:p><w:hyperlink><w:r><w:t>متن &amp; امن</w:t><w:tab/><w:t>پایان</w:t></w:r></w:hyperlink><w:r><w:br/></w:r></w:p><w:tbl><w:tr><w:tc>${para('یک')}</w:tc><w:tc>${para('دو')}</w:tc></w:tr></w:tbl>`);

async function main() {
  const schema = demoLetterSchema(), parsed = importDemoWord(zip(source));
  assert.equal(parsed.content.length, 3); assert.equal(parsed.content[0].type, 'heading');
  assert.deepEqual(parsed.content[0].content?.[0].marks?.map(mark => mark.type), ['bold', 'italic']);
  assert.equal(parsed.content[1].content?.[0].text, 'متن & امن'); assert.equal(parsed.content[1].content?.[1].text, '\t');
  assert.equal(parsed.content[2].type, 'table'); assert.equal(parsed.content[2].content?.[0].content?.length, 2);
  schema.nodeFromJSON({ type: 'doc', content: parsed.content }).check();
  const wordDoc = schema.nodeFromJSON({ type: 'doc', content: parsed.content });
  const exported = await makeDemoWordBlob(wordDoc), roundtrip = importDemoWord(new Uint8Array(await exported.blob.arrayBuffer()));
  assert.equal(roundtrip.content[0].type, 'heading'); assert.equal(roundtrip.content[2].type, 'table');
  const listDoc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'orderedList', attrs: { start: 4, demoListStyle: 'decimal' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'چهارم' }] }] }, { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'پنجم' }] }] }] },
    { type: 'bulletList', attrs: { demoListStyle: 'circle' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'گلوله' }] }] }] },
    { type: 'orderedList', attrs: { start: 2, demoListStyle: 'lower-alpha' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'حروف' }] }] }] }
  ] });
  const listBlob = await makeDemoWordBlob(listDoc), listRoundtrip = importDemoWord(new Uint8Array(await listBlob.blob.arrayBuffer()));
  assert.deepEqual(listRoundtrip.content.map(item => item.type), ['orderedList', 'bulletList', 'orderedList']);
  assert.equal(listRoundtrip.content[0].attrs?.start, 4); assert.equal(listRoundtrip.content[0].content?.length, 2);
  assert.equal(listRoundtrip.content[1].attrs?.demoListStyle, 'circle'); assert.equal(listRoundtrip.content[2].attrs?.demoListStyle, 'lower-alpha'); assert.equal(listRoundtrip.content[2].attrs?.start, 2);
  schema.nodeFromJSON({ type: 'doc', content: listRoundtrip.content }).check();
  const rel = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="n" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>';
  const listTypes = types.replace('</Types>', '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>');
  const numbering = `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride></w:num></w:numbering>`;
  const listPara = (text: string, level = 0) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const numberedZip = (body: string, relationships = rel, number = numbering) => zipSync({ '[Content_Types].xml': strToU8(listTypes), 'word/document.xml': strToU8(wrap(body)), 'word/numbering.xml': strToU8(number), 'word/_rels/document.xml.rels': strToU8(relationships) });
  const split = importDemoWord(numberedZip(listPara('اول') + listPara('دوم') + para('وقفه') + listPara('سوم')));
  assert.deepEqual(split.content.map(item => item.type), ['orderedList', 'paragraph', 'orderedList']);
  assert.equal(split.content[0].attrs?.start, 5); assert.equal(split.content[2].attrs?.start, 7);
  const nested = importDemoWord(numberedZip(listPara('والد') + listPara('فرزند', 1) + listPara('ادامه')));
  assert.ok(nested.content.every(item => item.type === 'paragraph') && nested.warnings.some(w => w.includes('فهرست چندسطحی')));
  const inTable = importDemoWord(numberedZip(listPara('قبل') + `<w:tbl><w:tr><w:tc>${listPara('سلول')}</w:tc></w:tr></w:tbl>` + listPara('بعد')));
  assert.equal(inTable.content[0].type, 'paragraph'); assert.equal(inTable.content[2].type, 'paragraph'); assert.ok(inTable.warnings.some(w => w.includes('فهرست چندسطحی')));
  const external = importDemoWord(numberedZip(listPara('بیرونی'), rel.replace('Target="numbering.xml"', 'TargetMode="External" Target="numbering.xml"')));
  assert.equal(external.content[0].type, 'paragraph'); assert.ok(external.warnings.some(w => w.includes('فهرست چندسطحی')));
  const unsupported = importDemoWord(numberedZip(listPara('رومی'), rel, numbering.replace('w:val="decimal"', 'w:val="upperRoman"')));
  assert.equal(unsupported.content[0].type, 'paragraph'); assert.ok(unsupported.warnings.some(w => w.includes('فهرست چندسطحی')));
  const duplicatedNumber = numbering.replace('</w:numbering>', '<w:num w:numId="7"><w:abstractNumId w:val="2"/></w:num></w:numbering>');
  const duplicate = importDemoWord(numberedZip(listPara('تکراری'), rel, duplicatedNumber));
  assert.equal(duplicate.content[0].type, 'paragraph'); assert.ok(duplicate.warnings.some(w => w.includes('فهرست چندسطحی')));
  const overflowNumber = numbering.replace('w:startOverride w:val="5"', 'w:startOverride w:val="2147483647"');
  const overflow = importDemoWord(numberedZip(listPara('آخر') + listPara('بیشتر'), rel, overflowNumber));
  assert.equal(overflow.content[0].attrs?.start, 2147483647); assert.equal(overflow.content[1].type, 'paragraph'); assert.ok(overflow.warnings.some(w => w.includes('فهرست چندسطحی')));
  const maliciousPath = importDemoWord(numberedZip(listPara('مسیر'), rel.replace('numbering.xml', '../numbering.xml')));
  assert.equal(maliciousPath.content[0].type, 'paragraph');
  const noExplicitLevel = importDemoWord(numberedZip(listPara('بدون سطح').replace('<w:ilvl w:val="0"/>', '')));
  assert.equal(noExplicitLevel.content[0].type, 'paragraph'); assert.ok(noExplicitLevel.warnings.some(w => w.includes('فهرست چندسطحی')));
  const brokenNumbering = importDemoWord(numberedZip(listPara('خراب'), rel, '<broken>'));
  assert.equal(brokenNumbering.content[0].type, 'paragraph'); assert.ok(brokenNumbering.warnings.some(w => w.includes('تعریف فهرست')));
  const missing = importDemoWord(zip(wrap(listPara('نامعلوم'))));
  assert.equal(missing.content[0].type, 'paragraph'); assert.ok(missing.warnings.some(w => w.includes('فهرست چندسطحی')));
  const hidden = importDemoWord(zip(wrap('<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>محرمانه</w:t></w:r><w:r><w:t>آشکار</w:t></w:r><w:del><w:r><w:t>حذف شده</w:t></w:r></w:del></w:p>')));
  assert.equal(hidden.content[0].content?.map(item => item.text).join(''), 'آشکار');
  const corrupt = zip(source); const ce = corrupt.length - 22, cv = new DataView(corrupt.buffer, corrupt.byteOffset, corrupt.byteLength), cc = cv.getUint32(ce + 16, true); cv.setUint32(cc + 16, cv.getUint32(cc + 16, true) ^ 1, true);
  assert.throws(() => importDemoWord(corrupt));
  const complex = importDemoWord(zip(wrap(`<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${para('ادغام')}</w:tc></w:tr></w:tbl>`)));
  assert.equal(complex.content[0].type, 'paragraph'); assert.ok(complex.warnings.some(w => w.includes('جدول پیچیده')));
  assert.throws(() => importDemoWord(zip(wrap(''))));
  assert.throws(() => importDemoWord(zip('<!DOCTYPE x [<!ENTITY x "x">]><x/>')));
  assert.throws(() => importDemoWord(zip(source, '<Types/>')));
  assert.throws(() => importDemoWord(zip(wrap(para('x').repeat(2001)))), /limit/);
  assert.throws(() => importDemoWord(zip(wrap(para('x'.repeat(200_001))))), /limit/);
  assert.throws(() => importDemoWord(new Uint8Array([1, 2, 3])));
  // Metadata cannot hide a much larger DEFLATE stream from the output cap.
  const dishonest = zip(wrap(para('Z'.repeat(1_000_000))));
  const dv = new DataView(dishonest.buffer, dishonest.byteOffset, dishonest.byteLength), de = dishonest.length - 22;
  let dp = dv.getUint32(de + 16, true);
  for (let i = 0; i < dv.getUint16(de + 10, true); i++) {
    const n = dv.getUint16(dp + 28, true), x = dv.getUint16(dp + 30, true), c = dv.getUint16(dp + 32, true);
    if (new TextDecoder().decode(dishonest.subarray(dp + 46, dp + 46 + n)) === 'word/document.xml') dv.setUint32(dp + 24, 100, true);
    dp += 46 + n + x + c;
  }
  assert.throws(() => importDemoWord(dishonest));
  const encrypted = zip(source); const end = encrypted.length - 22; const view = new DataView(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength), cd = view.getUint32(end + 16, true); view.setUint16(cd + 8, view.getUint16(cd + 8, true) | 1, true);
  assert.throws(() => importDemoWord(encrypted));
  const oversized = zip(source); const e2 = oversized.length - 22, v2 = new DataView(oversized.buffer, oversized.byteOffset, oversized.byteLength), c2 = v2.getUint32(e2 + 16, true); v2.setUint32(c2 + 24, 9 * 1024 * 1024, true);
  assert.throws(() => importDemoWord(oversized));

  const doc = schema.nodeFromJSON(demoLetterDocumentFromText('متن قبلی'));
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 3), plugins: [history()] });
  const viewEditor = { editable: true, get state() { return state; }, dispatch(tr: any) { state = state.apply(tr); } } as any;
  assert.equal(canInsertDemoWord(state), true);
  assert.equal(applyDemoWordImport(viewEditor, parsed.content, 'insert', doc), true);
  assert.ok(state.doc.textContent.includes('متن قبلی'.slice(0, 2)) && state.doc.textContent.includes('عنوان'));
  assert.equal(undo(state, tr => { state = state.apply(tr); }), true); assert.deepEqual(state.doc.toJSON(), doc.toJSON());
  assert.equal(redo(state, tr => { state = state.apply(tr); }), true); assert.ok(state.doc.textContent.includes('عنوان'));
  assert.equal(applyDemoWordImport(viewEditor, parsed.content, 'replace', doc), false);
  const before = state.doc; assert.equal(applyDemoWordImport(viewEditor, parsed.content, 'replace', before), true);
  assert.equal(state.doc.firstChild?.type.name, 'heading'); assert.equal(undo(state, tr => { state = state.apply(tr); }), true); assert.deepEqual(state.doc.toJSON(), before.toJSON());
  const referenceDoc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'شماره', marks: [{ type: 'demoInlineReference', attrs: { occurrenceId: 'id', targetId: 'target' } }] }] }] });
  state = EditorState.create({ doc: referenceDoc, selection: TextSelection.create(referenceDoc, 2), plugins: [history()] });
  assert.equal(containsDemoWordImportReferences(referenceDoc), true); assert.equal(canInsertDemoWord(state), false);
  assert.equal(applyDemoWordImport(viewEditor, parsed.content, 'replace', referenceDoc), false);
  const bad = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] });
  state = EditorState.create({ doc: bad, selection: TextSelection.create(bad, 1), plugins: [history()] });
  assert.equal(applyDemoWordImport(viewEditor, [{ type: 'missing' }], 'replace', bad), false); assert.equal(state.doc, bad);
  console.log('✓ bounded DOCX import, formatting, table fallback, selection guards and history OK');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
