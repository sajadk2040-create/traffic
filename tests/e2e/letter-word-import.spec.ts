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
  const input = dialog.getByLabel('انتخاب فایل Word'); await input.setInputFiles(file); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('عنوان وارده');
  await dialog.getByRole('button', { name: 'درج محتوای Word در محل انتخاب' }).click(); await expect(editor.locator('h1')).toHaveCount(1); await expect(editor.locator('table')).toHaveCount(1); await expect(editor).toContainText('متن قدیمی');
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
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(110_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click();
  const input = dialog.getByLabel('انتخاب فایل Word'); await input.setInputFiles(imageDocx(pngFixture)); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('شرح واردشده');
  await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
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
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(100_000);
  const p = (text, props, runProps = '') => `<w:p><w:pPr>${props}</w:pPr><w:r>${runProps ? `<w:rPr>${runProps}</w:rPr>` : ''}<w:t>${text}</w:t></w:r></w:p>`;
  const contents = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('راست در سند راست‌به‌چپ', '<w:bidi/><w:jc w:val="left"/><w:spacing w:before="120" w:after="60" w:line="360" w:lineRule="auto"/>', '<w:color w:val="aB12ef"/><w:sz w:val="34"/><w:szCs w:val="34"/><w:vertAlign w:val="superscript"/><w:highlight w:val="yellow"/><w:rFonts w:ascii="B Mitra" w:hAnsi="B Mitra" w:cs="B Mitra" w:eastAsia="B Mitra"/>')}${p('چپ در سند چپ‌به‌راست', '<w:bidi w:val="0"/><w:jc w:val="left"/>')}${p('وسط بدون جهت صریح', '<w:jc w:val="center"/><w:pageBreakBefore/>', '<w:shd w:val="clear" w:fill="FEF08A"/>')}${p('تراز مبهم', '<w:jc w:val="right"/><w:spacing w:line="500" w:lineRule="exact"/>', '<w:color w:val="auto"/><w:sz w:val="24"/><w:vertAlign w:val="invalid"/><w:highlight w:val="invalid"/><w:rFonts w:ascii="Arial"/>')}<w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:color="94a3b8" w:sz="6"/><w:between w:val="single" w:color="94a3b8" w:sz="6"/></w:pBdr><w:bidi/><w:spacing w:after="80" w:before="80"/></w:pPr></w:p><w:tbl><w:tr><w:tc>${p('بند جدول', '<w:bidi w:val="0"/><w:jc w:val="right"/>', '<w:vertAlign w:val="subscript"/><w:highlight w:val="darkBlue"/>')}</w:tc></w:tr></w:tbl></w:body></w:document>`;
  const formattedFile = { name: 'alignment.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(zipSync({ '[Content_Types].xml': strToU8(types), 'word/document.xml': strToU8(contents) })) };
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('ورود فایل Word آزمایشی', { exact: true }).click(); await dialog.getByLabel('انتخاب فایل Word').setInputFiles(formattedFile);
  await expect(dialog.getByText(/جهت یا تراز بعضی بندها مبهم/)).toBeVisible(); await expect(dialog.getByText(/فاصله بعضی بندها پشتیبانی‌نشده/)).toBeVisible(); await expect(dialog.getByText(/رنگ خودکار، وابسته به قالب/)).toBeVisible(); await expect(dialog.getByText(/اندازه قلم بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/بالانویس یا پایین‌نویس بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/رنگ برجسته‌سازی بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/نصب‌بودن آن بررسی نشده/)).toBeVisible(); await expect(dialog.getByText(/نام قلم بعضی متن‌ها/)).toBeVisible(); await expect(dialog.getByText(/سایه متن Word به برجسته‌سازی ملایم/)).toBeVisible(); await expect(dialog.getByText(/شروع بند از صفحهٔ بعد به شکست صفحهٔ جدا/)).toBeVisible(); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('شکست صفحه دستی'); await expect(dialog.getByLabel('پیش‌نمایش متن Word')).toContainText('خط افقی'); await dialog.getByRole('button', { name: 'جایگزینی کل متن با Word' }).click(); await dialog.getByRole('button', { name: 'تأیید جایگزینی متن' }).click();
  const rtl = editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }); await expect(rtl.locator('sup')).toContainText('راست در سند راست‌به‌چپ'); await expect(rtl.locator('mark')).toHaveCSS('background-color', 'rgb(255, 255, 0)'); await expect(rtl).toHaveAttribute('dir', 'rtl'); await expect(rtl).toHaveCSS('text-align', 'right'); await expect(rtl).toHaveCSS('margin-top', '8px'); await expect(rtl).toHaveCSS('margin-bottom', '4px'); await expect(rtl).toHaveAttribute('style', /line-height: 1.5/); await expect(rtl.locator('span')).toHaveCSS('color', 'rgb(171, 18, 239)'); await expect(rtl.locator('span')).toHaveCSS('font-size', '22.6667px'); await expect(rtl.locator('span')).toHaveCSS('font-family', /B Mitra/i);
  const ltr = editor.locator('p').filter({ hasText: 'چپ در سند چپ‌به‌راست' }); await expect(ltr).toHaveAttribute('dir', 'ltr'); await expect(ltr).toHaveCSS('text-align', 'left');
  await expect(editor.locator('p').filter({ hasText: 'وسط بدون جهت صریح' })).toHaveCSS('text-align', 'center'); await expect(editor.locator('p').filter({ hasText: 'وسط بدون جهت صریح' }).locator('mark')).toHaveCSS('background-color', 'rgb(254, 240, 138)');
  await expect(editor.locator('[data-demo-page-break="true"]')).toHaveCount(2); await expect(editor.locator('hr')).toHaveCount(1); const table = editor.locator('table p').filter({ hasText: 'بند جدول' }); await expect(table.locator('sub')).toContainText('بند جدول'); await expect(table.locator('mark')).toHaveCSS('background-color', 'rgb(0, 0, 128)'); await expect(table).toHaveAttribute('dir', 'ltr'); await expect(table).toHaveCSS('text-align', 'right');
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('تراز مبهم'); await page.keyboard.press('Control+Shift+z'); await expect(editor).toContainText('تراز مبهم');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(editor.locator('p').filter({ hasText: 'چپ در سند چپ‌به‌راست' })).toHaveAttribute('dir', 'ltr'); await expect(editor.locator('sup')).toContainText('راست در سند راست‌به‌چپ'); await expect(editor.locator('[data-demo-page-break="true"]')).toHaveCount(2); await expect(editor.locator('hr')).toHaveCount(1); await expect(editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }).locator('mark')).toHaveCSS('background-color', 'rgb(255, 255, 0)'); await expect(editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }).locator('span')).toHaveCSS('font-family', /B Mitra/i); await expect(editor.locator('p').filter({ hasText: 'راست در سند راست‌به‌چپ' }).locator('span')).toHaveCSS('color', 'rgb(171, 18, 239)');
});
