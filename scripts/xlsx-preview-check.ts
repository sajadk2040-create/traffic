import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { previewDemoXlsx, DEMO_XLSX_MAX_BYTES } from '../src/components/letterXlsxPreviewModel';
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const file = (options: { sheet?: string; external?: boolean; type?: string; hidden?: boolean } = {}) => zipSync({
  '[Content_Types].xml': strToU8(`<Types xmlns="${CT}"><Override PartName="/xl/workbook.xml" ContentType="${options.type ?? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'}"/></Types>`),
  'xl/workbook.xml': strToU8(`<workbook xmlns="${S}" xmlns:r="${R}"><sheets><sheet name="اول" r:id="r1"/><sheet name="دوم" r:id="r2" ${options.hidden ? 'state="hidden"' : ''}/></sheets></workbook>`),
  'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${PR}"><Relationship Id="r1" Type="${R}/worksheet" Target="${options.external ? 'https://example.invalid/sheet1.xml' : 'worksheets/sheet1.xml'}" ${options.external ? 'TargetMode="External"' : ''}/><Relationship Id="r2" Type="${R}/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>`),
  'xl/sharedStrings.xml': strToU8(`<sst xmlns="${S}"><si><t>نام فارسی</t></si></sst>`),
  'xl/worksheets/sheet1.xml': strToU8(options.sheet ?? `<worksheet xmlns="${S}"><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>SUM(1,2)</f><v>3</v></c><c r="C2" t="inlineStr"><is><t>متن</t></is></c><c r="M1"><v>7</v></c></row></sheetData></worksheet>`),
  'xl/worksheets/sheet2.xml': strToU8(`<worksheet xmlns="${S}"><sheetData><row><c r="A1"><v>42</v></c></row></sheetData></worksheet>`),
}, { level: 0 });
const preview = previewDemoXlsx(file());
assert.equal(preview.sheets.length, 2); assert.equal(preview.sheets[0].rows[0][0], 'نام فارسی'); assert.equal(preview.sheets[0].rows[0][1], '=SUM(1,2)');
assert.equal(preview.sheets[0].rows[1][2], 'متن'); assert.equal(preview.sheets[0].truncated, true); assert.equal(preview.sheets[0].hasFormula, true); assert.equal(preview.sheets[1].rows[0][0], '42');
const hidden = previewDemoXlsx(file({ hidden: true })); assert.equal(hidden.sheets.length, 1); assert.equal(hidden.omittedSheets, true);
assert.throws(() => previewDemoXlsx(file({ external: true })), /relationship/);
assert.throws(() => previewDemoXlsx(file({ type: 'application/vnd.ms-excel.sheet.macroEnabled.main+xml' })), /type/);
assert.throws(() => previewDemoXlsx(file({ sheet: `<!DOCTYPE x [<!ENTITY e "bad">]><worksheet xmlns="${S}"/>` })), /xml/);
assert.throws(() => previewDemoXlsx(file({ sheet: `<worksheet xmlns="${S}"><c r="A1" t="s"><v>9999</v></c></worksheet>` })), /shared/);
assert.throws(() => previewDemoXlsx(new Uint8Array(DEMO_XLSX_MAX_BYTES + 1)), /size/);
const tampered = file(); const nameLength = tampered[26] | tampered[27] << 8, extraLength = tampered[28] | tampered[29] << 8; tampered[30 + nameLength + extraLength + 10] ^= 1;
assert.throws(() => previewDemoXlsx(tampered), /zip/);
const long = previewDemoXlsx(file({ sheet: `<worksheet xmlns="${S}"><c r="A1" t="inlineStr"><is><t>${'x'.repeat(1001)}</t></is></c></worksheet>` }));
assert.equal(long.sheets[0].rows[0][0].length, 1000); assert.equal(long.sheets[0].truncated, true);
console.log('✓ XLSX preview: bounded cells, literal formulas, hidden sheets and unsafe structures');
