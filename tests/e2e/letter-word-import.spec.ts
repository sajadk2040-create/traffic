// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { readFile } from 'node:fs/promises';
const types = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const doc = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>عنوان وارده</w:t></w:r></w:p><w:p><w:r><w:t>متن وارد شده</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>خانه اول</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>خانه دوم</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
const file = { name: 'test.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(doc) })) };

test('DOCX insertion and guarded replacement are undoable and keep simple structure', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click(); await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' }); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('متن قدیمی');
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click();
  const input = dialog.getByLabel('انتخاب فایل Word'); await input.setInputFiles(file); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('عنوان وارده'); const summary = dialog.getByRole('group', { name: 'خلاصه محتوای قابل ورود Word' }); await expect(summary).toContainText('جدول: ۱'); await expect(summary).toContainText('عنوان: ۱'); await expect(summary).toContainText('بندهای داخل جدول');
  await dialog.getByRole('button', { name: 'درج محتوای Word در محل انتخاب' }).click(); await expect(summary).toHaveCount(0); await expect(editor.locator('h1')).toHaveCount(1); await expect(editor.locator('table')).toHaveCount(1); await expect(editor).toContainText('متن قدیمی');
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('عنوان وارده');
  await input.setInputFiles(file); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'انصراف از جایگزینی' }).click(); await expect(editor).toContainText('متن قدیمی');
  await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await editor.click(); await page.keyboard.press('End'); await page.keyboard.insertText(' تغییر');
  await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click(); await expect(dialog.getByText(/سند یا محل انتخاب تغییر کرده/)).toBeVisible(); await expect(editor).toContainText('تغییر');
  await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click(); await expect(editor).not.toContainText('متن قدیمی');
  await page.keyboard.press('Control+z'); await expect(editor).toContainText('تغییر'); await page.keyboard.press('Control+Shift+z'); await expect(editor).toContainText('عنوان وارده');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(editor.locator('table')).toHaveCount(1);
});

test('numbering in DOCX imports flat lists, preserves restarts and roundtrips to Word', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(100_000);
  const p = (id, text) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p(7, 'پنجم')}${p(7, 'ششم')}<w:p><w:r><w:t>وقفه</w:t></w:r></w:p>${p(7, 'هفتم')}${p(8, 'نشانه')}</w:body></w:document>`;
  const number = '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="5"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="8"><w:abstractNumId w:val="2"/></w:num></w:numbering>';
  const rel = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="n" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>';
  const cts = types.replace('</Types>', '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>');
  const listFile = { name: 'lists.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(cts), 'word/document.xml': strToU8(xml), 'word/numbering.xml': strToU8(number), 'word/_rels/document.xml.rels': strToU8(rel) })) };
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(listFile);
  await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('پنجم'); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  await expect(editor.locator('ol')).toHaveCount(2); await expect(editor.locator('ol').nth(0)).toHaveAttribute('start', '5'); await expect(editor.locator('ol').nth(1)).toHaveAttribute('start', '7');
  await expect(editor.locator('ul')).toHaveCount(1); await expect(editor.locator('li')).toHaveCount(4);
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('پنجم'); await page.keyboard.press('Control+Shift+z'); await expect(editor.locator('ol')).toHaveCount(2);
  await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click(); await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'دریافت Word آزمایشی' }).click()]);
  const zip = unzipSync(new Uint8Array(await readFile(await download.path())));
  expect(strFromU8(zip['word/document.xml'])).toContain('<w:numPr>'); expect(strFromU8(zip['word/numbering.xml'])).toContain('w:val="5"'); expect(strFromU8(zip['word/numbering.xml'])).toContain('w:val="7"');
});

const pngFixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAADIAQMAAAD82yWhAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEWt2Ob///9KyreRAAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFQYDCY9ATz0AAAAhSURBVGje7cExAQAAAMKg9U9tDQ+gAAAAAAAAAAAAgBcDJ9gAAZxAaBEAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjFUMDY6MDM6MDkrMDA6MDDLoCGeAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTIxVDA2OjAzOjA5KzAwOjAwuv2ZIgAAAABJRU5ErkJggg==', 'base64');
function imageDocx(image: Buffer) {
  const contentTypes = types.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
  const relationship = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="pic1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>';
  const imageXml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>متن ورودی</w:t></w:r></w:p><w:p><w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="952500"/><wp:docPr id="1" name="تصویر" descr="شرح واردشده"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="pic1"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm/><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>';
  return { name: 'images.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(contentTypes), 'word/document.xml': strToU8(imageXml), 'word/_rels/document.xml.rels': strToU8(relationship), 'word/media/image1.png': image })) };
}

test('embedded images are decoded locally, counted, undoable and exported', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(160_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click();
  const input = dialog.getByLabel('انتخاب فایل Word'); await input.setInputFiles(imageDocx(pngFixture)); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('شرح واردشده'); const imagePreview = dialog.getByRole('region', { name: 'پیش‌نمایش تصاویر Word' }); const thumbnail = imagePreview.getByRole('img', { name: 'پیش‌نمایش: شرح واردشده' }); await expect(thumbnail).toBeVisible(); await expect(thumbnail).toHaveAttribute('src', /^data:image\/png;base64,/); expect(await thumbnail.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([400, 200]); await expect(editor.locator('img[alt="شرح واردشده"]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  await expect(imagePreview).toHaveCount(0);
  const images = editor.locator('img[alt="شرح واردشده"]'); await expect(images).toHaveCount(1); await expect(images.first()).toHaveCSS('width', '200px');
  expect(await images.first().evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([400, 200]);
  await page.keyboard.press('Control+z'); await expect(images).toHaveCount(0); await page.keyboard.press('Control+Shift+z'); await expect(images).toHaveCount(1);
  for (let count = 2; count <= 3; count++) { await editor.locator('p').first().click(); await input.setInputFiles(imageDocx(pngFixture)); await dialog.getByRole('button', { name: 'درج محتوای Word در محل انتخاب' }).click(); await expect(images).toHaveCount(count); }
  await editor.locator('p').first().click(); await input.setInputFiles(imageDocx(pngFixture)); await expect(dialog.getByText(/از سقف سه تصویر بیشتر می‌شود/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'درج محتوای Word در محل انتخاب' })).toBeDisabled(); await expect(dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(images).toHaveCount(3);
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click(); await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'دریافت Word آزمایشی' }).click()]);
  const zip = unzipSync(new Uint8Array(await readFile(await download.path()))), media = Object.keys(zip).filter(name => name.startsWith('word/media/') && !name.endsWith('/'));
  expect(media.length).toBeGreaterThan(0); expect(Buffer.from(zip[media[0]])).toEqual(pngFixture);
});

test('a PNG with corrupted image data is skipped and does not modify content', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(100_000);
  const damaged = Buffer.from(pngFixture); let offset = 8;
  while (offset + 12 <= damaged.length) { const length = damaged.readUInt32BE(offset); if (damaged.toString('ascii', offset + 4, offset + 8) === 'IDAT') { damaged[offset + 8] = 0; break; } offset += length + 12; }
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); const original = await editor.innerText();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(imageDocx(damaged));
  await expect(dialog.getByText(/برخی تصاویر Word منتقل نشدند/)).toBeVisible(); expect(await editor.innerText()).toBe(original); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).not.toContainText('شرح واردشده');
});

test('explicit paragraph alignment and direction survive Word import', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(150_000);
  const p = (text, props, runProps = '') => `<w:p><w:pPr>${props}</w:pPr><w:r>${runProps ? `<w:rPr>${runProps}</w:rPr>` : ''}<w:t>${text}</w:t></w:r></w:p>`;
  const contents = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('راست در سند راست‌به‌چپ', '<w:bidi/><w:jc w:val="left"/><w:spacing w:before="120" w:after="60" w:line="360" w:lineRule="auto"/>', '<w:b/><w:bCs w:val="0"/><w:u w:val="double"/><w:color w:val="aB12ef"/><w:sz w:val="34"/><w:szCs w:val="34"/><w:vertAlign w:val="superscript"/><w:highlight w:val="yellow"/><w:rFonts w:ascii="B Mitra" w:hAnsi="B Mitra" w:cs="B Mitra" w:eastAsia="B Mitra"/>')}${p('چپ در سند چپ‌به‌راست', '<w:bidi w:val="0"/><w:jc w:val="left"/>')}${p('وسط بدون جهت صریح', '<w:jc w:val="center"/><w:pageBreakBefore/>', '<w:shd w:val="clear" w:fill="FEF08A"/>')}${p('تراز مبهم', '<w:jc w:val="right"/><w:spacing w:line="500" w:lineRule="exact"/>', '<w:color w:val="auto"/><w:sz w:val="24"/><w:vertAlign w:val="invalid"/><w:highlight w:val="invalid"/><w:rFonts w:ascii="Arial"/>')}<w:p><w:fldSimple w:instr="DDEAUTO never-fetch.invalid"><w:r><w:t>نتیجه میدان</w:t><w:noBreakHyphen/><w:t>ثبت‌شده</w:t></w:r></w:fldSimple></w:p><w:p><w:bookmarkStart w:id="3" w:name="target"/><w:bookmarkEnd w:id="3"/><w:hyperlink w:anchor="target"><w:r><w:t>پیوند نمونه</w:t></w:r></w:hyperlink></w:p><w:p><w:r><w:t>پیش از شکست میانی</w:t><w:br w:type="page"/><w:t>پس از شکست میانی</w:t></w:r></w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:color="94a3b8" w:sz="6"/><w:between w:val="single" w:color="94a3b8" w:sz="6"/></w:pBdr><w:bidi/><w:spacing w:after="80" w:before="80"/></w:pPr></w:p><w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="4500"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="2700"/></w:tblGrid><w:tr><w:trPr><w:trHeight w:val="1200" w:hRule="atLeast"/><w:tblHeader/></w:trPr><w:tc><w:tcPr><w:tcW w:type="dxa" w:w="1800"/><w:tcBorders><w:top w:val="dashed" w:sz="12" w:color="0369a1"/><w:right w:val="nil"/><w:bottom w:val="dashed" w:sz="12" w:color="0369a1"/><w:left w:val="nil"/></w:tcBorders><w:shd w:val="clear" w:fill="E0F2FE"/><w:vAlign w:val="center"/></w:tcPr>${p('بند جدول', '<w:bidi w:val="0"/><w:jc w:val="right"/>', '<w:vertAlign w:val="subscript"/><w:highlight w:val="darkBlue"/>')}</w:tc><w:tc><w:tcPr><w:tcW w:type="dxa" w:w="2700"/><w:tcBorders><w:top w:val="double"/></w:tcBorders><w:shd w:val="clear" w:fill="FF0000"/><w:vAlign w:val="both"/></w:tcPr>${p('رنگ نامعتبر', '')}</w:tc></w:tr><w:tr><w:trPr><w:trHeight w:val="900" w:hRule="exact"/><w:tblHeader/></w:trPr><w:tc><w:tcPr><w:tcW w:type="dxa" w:w="1800"/></w:tcPr>${p('ردیف دوم', '')}</w:tc><w:tc><w:tcPr><w:tcW w:type="dxa" w:w="2700"/></w:tcPr>${p('خانه دوم', '')}</w:tc></w:tr></w:tbl><w:tbl><w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="1500"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('خانه افقی ادغام‌شده', '')}</w:tc></w:tr><w:tr><w:tc>${p('خانه اول زیرین', '')}</w:tc><w:tc>${p('خانه دوم زیرین', '')}</w:tc></w:tr></w:tbl><w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr>${p('خانه عمودی ادغام‌شده', '')}</w:tc><w:tc>${p('کنار یک', '')}</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge/></w:tcPr><w:p/></w:tc><w:tc>${p('کنار دو', '')}</w:tc></w:tr></w:tbl></w:body></w:document>`;
  const formattedFile = { name: 'alignment.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(contents) })) };
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(formattedFile);
  await expect(dialog.getByText(/جهت یا تراز بعضی بندها مبهم/)).toBeVisible(); await expect(dialog.getByText(/فاصله بعضی بندها پشتیبانی‌نشده/)).toBeVisible(); await expect(dialog.getByText(/رنگ خودکار، وابسته به قالب/)).toBeVisible(); await expect(dialog.getByText(/اندازه قلم بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/بین خط فارسی و لاتین/)).toBeVisible(); await expect(dialog.getByText(/نوع یا رنگ زیرخط/)).toBeVisible(); await expect(dialog.getByText(/بالانویس یا پایین‌نویس بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/رنگ برجسته‌سازی بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/نصب‌بودن آن بررسی نشده/)).toBeVisible(); await expect(dialog.getByText(/نام قلم بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/رنگ پس‌زمینهٔ بعضی خانه‌های Word/)).toBeVisible(); await expect(dialog.getByText(/تراز عمودی بعضی خانه‌های Word/)).toBeVisible(); await expect(dialog.getByText(/خطوط بعضی خانه‌های Word/)).toBeVisible(); await expect(dialog.getByText(/ادغام افقی سادهٔ خانه‌های جدول/)).toBeVisible(); await expect(dialog.getByText(/ادغام عمودی سادهٔ خانه‌های جدول/)).toBeVisible(); await expect(dialog.getByText(/عرض ثابت ستون‌ها از Word/)).toBeVisible(); await expect(dialog.getByText(/ارتفاع بعضی ردیف‌های Word/)).toBeVisible(); await expect(dialog.getByText(/سرستون بعضی ردیف‌های Word/)).toBeVisible(); await expect(dialog.getByText(/ردیف تکرارشوندهٔ اول Word/)).toBeVisible(); await expect(dialog.getByText(/سایه متن Word به برجسته‌سازی ملایم/)).toBeVisible(); await expect(dialog.getByText(/فقط پیوند داخلی ساده به نشانهٔ نقطه‌ای/)).toBeVisible(); await expect(dialog.getByText(/نشانه‌های نقطه‌ای مستقل و یکتای Word/)).toBeVisible(); await expect(dialog.getByText(/شروع بند از صفحهٔ بعد به شکست صفحهٔ جدا/)).toBeVisible(); await expect(dialog.getByText(/میدان‌های Word اجرا یا به‌روزرسانی نمی‌شوند/)).toBeVisible(); await expect(dialog.getByText(/بند دارای شکست صفحه به چند بند/)).toBeVisible(); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('شکست صفحه دستی'); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('خط افقی'); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('نشانه: target'); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  const rtl = editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }); await expect(rtl.locator('sup')).toContainText('راست در سند راست‌به‌چپ'); await expect(rtl.locator('u')).toContainText('راست در سند راست‌به‌چپ'); await expect(rtl.locator('mark')).toHaveCSS('background-color', 'rgb(255, 255, 0)'); await expect(rtl).toHaveAttribute('dir', 'rtl'); await expect(rtl).toHaveCSS('text-align', 'right'); await expect(rtl).toHaveCSS('margin-top', '8px'); await expect(rtl).toHaveCSS('margin-bottom', '4px'); await expect(rtl).toHaveAttribute('style', /line-height: 1.5/); await expect(rtl.locator('span')).toHaveCSS('color', 'rgb(171, 18, 239)'); await expect(rtl.locator('span')).toHaveCSS('font-size', '22.6667px'); await expect(rtl.locator('span')).toHaveCSS('font-family', /B Mitra/i);
  const ltr = editor.locator('p').filter({ hasText: 'چپ در سند چپ‌به‌راست' }); await expect(ltr).toHaveAttribute('dir', 'ltr'); await expect(ltr).toHaveCSS('text-align', 'left');
  await expect(editor.locator('p').filter({ hasText: 'وسط بدون جهت صریح' })).toHaveCSS('text-align', 'center'); await expect(editor.locator('p').filter({ hasText: 'وسط بدون جهت صریح' }).locator('mark')).toHaveCSS('background-color', 'rgb(254, 240, 138)');
  await expect(editor.locator('[data-demo-page-break="true"]')).toHaveCount(3); await expect(editor.locator('hr')).toHaveCount(1); await expect(editor).toContainText('پیوند نمونه'); await expect(editor).toContainText('نتیجه میدان‑ثبت‌شده'); await expect(editor).not.toContainText('DDEAUTO'); await expect(editor.locator('p').filter({ hasText: 'پیش از شکست میانی' })).toHaveCount(1); await expect(editor.locator('p').filter({ hasText: 'پس از شکست میانی' })).toHaveCount(1); await expect(editor.locator('[data-demo-bookmark-link]')).toHaveCount(1); await expect(editor.locator('[data-demo-bookmark-link]')).toHaveAttribute('data-demo-bookmark-link', /^bm_[0-9a-f]{32}$/); await expect(editor.locator('[data-demo-bookmark="target"]')).toHaveCount(1); const table = editor.locator('table p').filter({ hasText: 'بند جدول' }); await expect(table.locator('sub')).toContainText('بند جدول'); await expect(table.locator('mark')).toHaveCSS('background-color', 'rgb(0, 0, 128)'); await expect(table).toHaveAttribute('dir', 'ltr'); await expect(table).toHaveCSS('text-align', 'right'); await expect(table.locator('..')).toHaveAttribute('data-demo-cell-background', 'sky'); await expect(table.locator('..')).toHaveCSS('background-color', 'rgb(224, 242, 254)'); await expect(table.locator('..')).toHaveAttribute('data-demo-cell-vertical-align', 'middle'); await expect(table.locator('..')).toHaveAttribute('data-demo-cell-edges', '1010'); await expect(table.locator('..')).toHaveAttribute('data-demo-cell-border-style', 'dashed'); await expect(table.locator('..')).toHaveCSS('vertical-align', 'middle'); await expect(editor.locator('table tr').first()).toHaveAttribute('data-demo-row-height', '80'); await expect(editor.locator('table tr').first().locator('th')).toHaveCount(2); await expect(editor.locator('table tr').nth(1).locator('td')).toHaveCount(2); await expect(editor.locator('table colgroup col').nth(0)).toHaveCSS('width', '120px'); await expect(editor.locator('table colgroup col').nth(1)).toHaveCSS('width', '180px'); await expect(editor.locator('td').filter({ hasText: 'خانه افقی ادغام‌شده' })).toHaveAttribute('colspan', '2'); await expect(editor.locator('td').filter({ hasText: 'خانه عمودی ادغام‌شده' })).toHaveAttribute('rowspan', '2'); await expect(editor.locator('td').filter({ hasText: 'خانه عمودی ادغام‌شده' })).toHaveAttribute('colspan', '2');
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('تراز مبهم'); await page.keyboard.press('Control+Shift+z'); await expect(editor).toContainText('تراز مبهم');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(editor.locator('p').filter({ hasText: 'چپ در سند چپ‌به‌راست' })).toHaveAttribute('dir', 'ltr'); await expect(editor.locator('sup')).toContainText('راست در سند راست‌به‌چپ'); await expect(editor.locator('[data-demo-page-break="true"]')).toHaveCount(3); await expect(editor.locator('hr')).toHaveCount(1); await expect(editor).toContainText('پیوند نمونه'); await expect(editor).toContainText('نتیجه میدان‑ثبت‌شده'); await expect(editor).not.toContainText('DDEAUTO'); await expect(editor.locator('p').filter({ hasText: 'پیش از شکست میانی' })).toHaveCount(1); await expect(editor.locator('p').filter({ hasText: 'پس از شکست میانی' })).toHaveCount(1); await expect(editor.locator('[data-demo-bookmark-link]')).toHaveCount(1); await expect(editor.locator('[data-demo-bookmark-link]')).toHaveAttribute('data-demo-bookmark-link', /^bm_[0-9a-f]{32}$/); await expect(editor.locator('[data-demo-bookmark="target"]')).toHaveCount(1); await expect(editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }).locator('mark')).toHaveCSS('background-color', 'rgb(255, 255, 0)'); await expect(editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }).locator('span')).toHaveCSS('font-family', /B Mitra/i); await expect(editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }).locator('span')).toHaveCSS('color', 'rgb(171, 18, 239)');
});

test('local B Mitra status retries and Word import guidance is current', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop browser coverage.'); test.setTimeout(100_000);
  await page.addInitScript(() => {
    const Original = window.FontFace; window.__fontProbeAvailable = false;
    window.FontFace = new Proxy(Original, { construct(target, args, newTarget) {
      if (args[0] === '__letter_local_mitra_probe__') return { load: () => window.__fontProbeAvailable ? Promise.resolve({}) : Promise.reject(new Error('unavailable')) };
      return Reflect.construct(target, args, newTarget);
    } });
  });
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const status = dialog.getByRole('group', { name: 'وضعیت قلم محلی B Mitra' });
  await expect(status.getByRole('status')).toContainText('در مرورگر تأیید نشد'); await page.evaluate(() => { window.__fontProbeAvailable = true; }); await status.getByRole('button', { name: 'بررسی دوباره قلم' }).click();
  await expect(status.getByRole('status')).toContainText('مرورگر توانست قلم محلی B Mitra را بارگذاری کند'); await expect(status).toContainText('وجود نسخه ضخیم و نمایش در Word جداگانه بررسی نشده است');
  await expect(dialog.getByText('ورود محدود DOCX از بخش «ابزارها و فایل»', { exact: false })).toBeVisible();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click();
  await expect(dialog.getByText('ورود محدود DOCX در بخش «ابزارها و فایل»', { exact: false })).toBeVisible(); await expect(dialog.getByText('ورود Word و خروجی PDF هنوز فراهم نیست.', { exact: true })).toHaveCount(0);
});

test('clearing a Word file cancels a pending read and permits reselecting it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  await page.addInitScript(() => {
    const original = File.prototype.arrayBuffer; let delayed = false;
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'slow.docx' || delayed) return original.call(this);
      delayed = true; const file = this;
      return new Promise(resolve => { window.__releaseDocxRead = () => { void original.call(file).then(bytes => { window.__docxReadFinished = true; resolve(bytes); }); }; });
    };
  });
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('متن محفوظ');
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); const input = dialog.getByLabel('انتخاب فایل Word');
  const slow = { ...file, name: 'slow.docx' }; await input.setInputFiles(slow); await expect(dialog.getByText('در حال خواندن فایل Word…')).toBeVisible(); await expect(dialog.getByText('فایل انتخاب‌شده: slow.docx')).toBeVisible();
  await dialog.getByRole('button', { name: 'پاک‌کردن فایل Word' }).click(); await expect(dialog.getByText('انتخاب فایل پاک شد؛ متن نامه تغییر نکرد.')).toBeVisible();
  await page.evaluate(() => window.__releaseDocxRead()); await expect.poll(() => page.evaluate(() => window.__docxReadFinished)).toBe(true);
  await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toHaveCount(0); await expect(editor).toContainText('متن محفوظ');
  await input.setInputFiles(slow); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('عنوان وارده'); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click();
  await expect(dialog.getByRole('group', { name: 'تأیید جایگزینی متن نامه' })).toBeVisible(); await dialog.getByRole('button', { name: 'پاک‌کردن فایل Word' }).click();
  await expect(dialog.getByRole('group', { name: 'تأیید جایگزینی متن نامه' })).toHaveCount(0); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toHaveCount(0); await expect(editor).toContainText('متن محفوظ');
});


test('long Word text preview can expand without changing the letter', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const text = 'الف'.repeat(650) + 'میانه' + 'ب'.repeat(5400) + 'پایان';
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`;
  const longFile = { name: 'long.docx', mimeType: file.mimeType, buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(xml) })) };
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); const original = await editor.innerText();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click();
  const input = dialog.getByLabel('انتخاب فایل Word'), preview = dialog.getByLabel('پیش‌نمایش متن Word'); await input.setInputFiles(longFile);
  await expect(preview).not.toContainText('میانه'); await expect(dialog.getByText(/ادامهٔ متن در این پیش‌نمایش/)).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش متن بیشتر' }).click(); await expect(preview).toContainText('میانه'); await expect(preview).not.toContainText('پایان'); await expect(dialog.getByText(/ادامهٔ متن در این پیش‌نمایش/)).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش پیش‌نمایش کوتاه' }).click(); await expect(preview).not.toContainText('میانه');
  await dialog.getByRole('button', { name: 'نمایش متن بیشتر' }).click(); await input.setInputFiles(file); await expect(preview).toContainText('عنوان وارده'); await expect(dialog.getByRole('button', { name: 'نمایش پیش‌نمایش کوتاه' })).toHaveCount(0); await expect(dialog.getByText(/ادامهٔ متن در این پیش‌نمایش/)).toHaveCount(0);
  expect(await editor.innerText()).toBe(original);
});

test('Word insertion explains unsupported cursor positions and updates when moved', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click();
  const input = dialog.getByLabel('انتخاب فایل Word'); await input.setInputFiles(file); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  await editor.locator('td').first().click(); await input.setInputFiles(file); const insert = dialog.getByRole('button', { name: 'درج محتوای Word در محل انتخاب' });
  await expect(insert).toBeDisabled(); await expect(dialog.getByText(/داخل جدول یا فهرست و در محل نشانه، پیوند نشانه یا ارجاع نامه/)).toBeVisible();
  await editor.locator('h1').click(); await expect(insert).toBeEnabled(); await expect(dialog.getByText(/داخل جدول یا فهرست و در محل نشانه، پیوند نشانه یا ارجاع نامه/)).toHaveCount(0);
  await insert.click(); await expect(editor.locator('table')).toHaveCount(2);
});

test('Word insertion reports and replaces the current text selection', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('متن قدیمی');
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(file);
  await expect(dialog.getByText('درج در آخرین محل مکان‌نمای ویرایشگر انجام می‌شود؛ متنی انتخاب نشده است.')).toBeVisible();
  await editor.locator('p').first().click(); await page.keyboard.press('Home'); await page.keyboard.press('Shift+End');
  await expect(dialog.getByText('بخشی از متن در ویرایشگر انتخاب شده است؛ با درج Word همان بخش جایگزین می‌شود.')).toBeVisible();
  await dialog.getByRole('button', { name: 'درج محتوای Word در محل انتخاب' }).click(); await expect(editor).not.toContainText('متن قدیمی'); await expect(editor).toContainText('عنوان وارده');
  await page.keyboard.press('Control+z'); await expect(editor).toContainText('متن قدیمی'); await expect(editor).not.toContainText('عنوان وارده');
});

test('tracked Word movement imports simple destination text but not deleted text', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>ابتدا</w:t></w:r><w:moveFrom w:id="1"><w:r><w:t>مبدأ قدیمی</w:t></w:r></w:moveFrom><w:moveTo w:id="1"><w:r><w:rPr><w:b/><w:bCs/></w:rPr><w:t>مقصد تازه</w:t></w:r></w:moveTo><w:del w:id="2"><w:r><w:delText>متن حذف‌شده</w:delText></w:r></w:del></w:p></w:body></w:document>';
  const tracked = { name: 'tracked.docx', mimeType: file.mimeType, buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(xml) })) };
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); const original = await editor.innerText();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(tracked);
  const preview = dialog.getByLabel('پیش‌نمایش متن Word'); await expect(preview).toContainText('مقصد تازه'); await expect(preview).not.toContainText('مبدأ قدیمی'); await expect(dialog.getByText(/تاریخچه و علامت‌گذاری تغییرات Word منتقل نمی‌شود/)).toBeVisible();
  await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  await expect(editor.locator('strong')).toContainText('مقصد تازه'); await expect(editor).not.toContainText('مبدأ قدیمی'); await expect(editor).not.toContainText('متن حذف‌شده');
  await page.keyboard.press('Control+z'); expect(await editor.innerText()).toBe(original);
});

test('Word notes and comments are specifically reported before import', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:commentRangeStart w:id="0"/><w:r><w:t>متن دارای ارجاع</w:t><w:footnoteReference w:id="1"/><w:endnoteReference w:id="2"/><w:commentReference w:id="0"/></w:r><w:commentRangeEnd w:id="0"/></w:p></w:body></w:document>';
  const annotated = { name: 'notes.docx', mimeType: file.mimeType, buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(xml) })) };
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); const original = await editor.innerText();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(annotated);
  await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('متن دارای ارجاع');
  for (const term of ['ارجاع پانوشت در بدنهٔ Word شناسایی شد', 'ارجاع پی‌نوشت در بدنهٔ Word شناسایی شد', 'نشانهٔ نظر در بدنهٔ Word شناسایی شد']) await expect(dialog.getByText(term, { exact: false })).toBeVisible();
  expect(await editor.innerText()).toBe(original); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  await expect(editor).toContainText('متن دارای ارجاع'); await page.keyboard.press('Control+z'); expect(await editor.innerText()).toBe(original);
});
