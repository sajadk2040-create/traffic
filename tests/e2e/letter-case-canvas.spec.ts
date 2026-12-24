// @ts-nocheck — Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
import { Document, Packer, Paragraph, TextRun } from 'docx';

test('case canvas displays saved letter links and supports zoom and navigation', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' }); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' شماره 123');
  await dialog.getByRole('listbox', { name: 'پیشنهاد نامه فرضی' }).getByRole('option', { name: /درخواست بررسی خرید خدمات/ }).click();
  await dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' }).getByRole('button', { name: 'افزودن به پیوست' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await expect(canvas.getByRole('article', { name: 'نامه مرکزی' })).toContainText('پیش‌نویس فرضی درخواست');
  await expect(canvas).toContainText('پیوست نامه'); await expect(canvas).toContainText('اتصال معتبر در متن: ۱');
  await expect(canvas.getByText('۱۰۰٪')).toBeVisible(); await canvas.getByRole('button', { name: 'بزرگ‌نمایی بوم' }).click(); await expect(canvas.getByText('۱۱۰٪')).toBeVisible();
  await canvas.getByRole('button', { name: 'مرکز بوم' }).click(); await expect(canvas.getByText('۱۰۰٪')).toBeVisible();
  const viewport = canvas.getByRole('region', { name: 'نمای قابل پیمایش بوم نامه' }); const before = await viewport.evaluate(el => el.scrollLeft);
  await canvas.getByRole('button', { name: 'چپ', exact: true }).click(); expect(await viewport.evaluate(el => el.scrollLeft)).toBeLessThan(before);
  await canvas.getByRole('button', { name: 'باز کردن نامه مرتبط' }).click(); await expect(dialog).toHaveCount(0); await expect(page.getByRole('dialog', { name: 'نامه فرضی درخواست بررسی خرید' })).toBeVisible();
});


test('case canvas works in a touch-emulated layout with sample attachments', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap();
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').tap();
  await page.locator('tbody tr').filter({ hasText: 'نامه فرضی درخواست بررسی خرید' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'نامه فرضی درخواست بررسی خرید' }); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).tap();
  const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await expect(canvas).toContainText('گزارش فرضی.pdf'); await expect(canvas).toContainText('تصویر فرضی.jpg'); await expect(canvas).toContainText('سابقه ارجاع فرضی');
  await canvas.getByRole('button', { name: 'کوچک‌نمایی بوم' }).tap(); await expect(canvas.getByText('۹۰٪')).toBeVisible();
  await canvas.getByRole('button', { name: 'راست', exact: true }).tap();
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).tap(); await expect(canvas).toHaveCount(0);
});

test('local image attachment can be previewed and its temporary URL is released', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  await page.addInitScript(() => { const revoke = URL.revokeObjectURL.bind(URL); window.__revokedPreviewUrls = []; URL.revokeObjectURL = url => { window.__revokedPreviewUrls.push(url); revoke(url); }; });
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click();
  const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  await panel.locator('input[type=file]').setInputFiles([
    { name: 'local.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') },
    { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') },
  ]);
  await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toContainText('local.png');
  await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click(); await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible(); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click();
  const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' }); await canvas.getByRole('button', { name: 'پیش‌نمایش تصویر local.png' }).click();
  const preview = canvas.getByRole('region', { name: 'پیش‌نمایش تصویر پیوست' }); const image = preview.getByRole('img', { name: 'پیش‌نمایش local.png' });
  await expect(image).toBeVisible(); await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
  const blobUrl = await image.getAttribute('src'); expect(blobUrl).toMatch(/^blob:/);
  await preview.getByRole('button', { name: 'بزرگ‌نمایی تصویر' }).click(); await expect(preview.getByText('۱۲۵٪')).toBeVisible();
  await preview.getByRole('button', { name: 'بستن پیش‌نمایش تصویر' }).click(); await expect(preview).toHaveCount(0);
  await expect(canvas.getByRole('button', { name: 'پیش‌نمایش تصویر local.png' })).toBeFocused();
  await expect.poll(() => page.evaluate(url => window.__revokedPreviewUrls.includes(url), blobUrl)).toBe(true);
  await canvas.getByRole('button', { name: 'پیش‌نمایش تصویر broken.png' }).click();
  await expect(preview.getByRole('alert')).toContainText('مرورگر نتوانست این تصویر را نمایش دهد');
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).click(); await expect(preview).toHaveCount(0);
});

function simplePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << >> /Contents 4 0 R >>',
    '<< /Length 25 >>\nstream\n1 0 0 rg 10 10 50 50 re f\nendstream',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << >> /Contents 6 0 R >>',
    '<< /Length 25 >>\nstream\n0 0 1 rg 10 10 50 50 re f\nendstream',
  ];
  let data = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(data)); data += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(data); data += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { data += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  data += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`; return Buffer.from(data);
}

test('local PDF preview renders pages without network requests and reports invalid input', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  const externalRequests = []; page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173/') && !request.url().startsWith('blob:')) externalRequests.push(request.url()); });
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  await panel.locator('input[type=file]').setInputFiles([{ name: 'sample.pdf', mimeType: 'application/pdf', buffer: simplePdf() }, { name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a PDF') }]);
  await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click(); await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByRole('button', { name: 'پیش‌نمایش PDF sample.pdf' }).click(); const preview = canvas.getByRole('region', { name: 'پیش‌نمایش PDF پیوست' });
  await expect(preview.getByText('صفحه ۱ از ۲')).toBeVisible(); await expect(preview.getByRole('status')).toHaveCount(0); await expect(preview.getByRole('alert')).toHaveCount(0);
  await expect(preview.getByRole('img', { name: 'تصویر صفحه ۱ PDF' })).toHaveAttribute('width', '200');
  const pixel = await preview.getByRole('img', { name: 'تصویر صفحه ۱ PDF' }).evaluate(el => Array.from(el.getContext('2d').getImageData(20, 270, 1, 1).data)); expect(pixel).toEqual([255, 0, 0, 255]);
  await preview.getByRole('button', { name: 'صفحه بعد' }).click(); await expect(preview.getByText('صفحه ۲ از ۲')).toBeVisible();
  await expect(preview.getByRole('img', { name: 'تصویر صفحه ۲ PDF' })).toHaveAttribute('width', '300');
  await preview.getByRole('button', { name: 'بزرگ‌نمایی PDF' }).click(); await expect(preview.getByText('۱۲۵٪')).toBeVisible();
  await expect(preview.getByRole('img', { name: 'تصویر صفحه ۲ PDF' })).toHaveAttribute('width', '375');
  await preview.getByRole('button', { name: 'بستن پیش‌نمایش PDF' }).click(); await expect(canvas.getByRole('button', { name: 'پیش‌نمایش PDF sample.pdf' })).toBeFocused();
  await canvas.getByRole('button', { name: 'پیش‌نمایش PDF bad.pdf' }).click(); await expect(preview.getByRole('alert')).toContainText('قابل نمایش نیست');
  expect(externalRequests).toEqual([]);
});

test('ZIP attachment lists metadata locally without extracting archive content', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  const externals = []; page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173/') && !request.url().startsWith('blob:')) externals.push(request.url()); });
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  const files = { '../unsafe.txt': strToU8('PRIVATE_CONTENT_MUST_NOT_APPEAR'), 'nested.zip': zipSync({ 'inside.txt': strToU8('nested secret') }) };
  for (let i = 0; i < 50; i++) files[`file-${String(i).padStart(2, '0')}.txt`] = strToU8('abc');
  await panel.locator('input[type=file]').setInputFiles([{ name: 'archive.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) }, { name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from('invalid') }]);
  await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toContainText('archive.zip');
  await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click(); await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByRole('button', { name: 'فهرست ZIP archive.zip' }).click(); const listing = canvas.getByRole('region', { name: 'فهرست محلی ZIP' });
  await expect(listing).toContainText('۵۲ مورد در فهرست'); await expect(listing).toContainText('../unsafe.txt'); await expect(listing).toContainText('نام نیازمند بررسی');
  await expect(listing).toContainText('nested.zip'); await expect(listing).not.toContainText('inside.txt'); await expect(listing).not.toContainText('PRIVATE_CONTENT_MUST_NOT_APPEAR');
  await expect(listing.getByLabel('محتویات ZIP').locator('li')).toHaveCount(50); await listing.getByRole('button', { name: 'موارد بعدی' }).click(); await expect(listing.getByLabel('محتویات ZIP').locator('li')).toHaveCount(2);
  await listing.getByRole('button', { name: 'بستن فهرست ZIP' }).click(); await expect(canvas.getByRole('button', { name: 'فهرست ZIP archive.zip' })).toBeFocused();
  await canvas.getByRole('button', { name: 'فهرست ZIP broken.zip' }).click(); await expect(listing.getByRole('alert')).toContainText('معتبر نیست'); expect(externals).toEqual([]);
});

test('local Word preview shows bounded plain text without changing the letter', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(160_000);
  const externals = []; page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173/') && !request.url().startsWith('blob:')) externals.push(request.url()); });
  const document = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun('Sample local Word preview'), new TextRun('x'.repeat(6500))] })] }] });
  const bytes = await Packer.toBuffer(document);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  await panel.locator('input[type=file]').setInputFiles([{ name: 'document.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes }, { name: 'broken.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('bad') }, { name: 'large.docx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) }]);
  await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toContainText('document.docx'); await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  const originalText = await canvas.getByLabel('متن ساده نامه در بوم').innerText();
  await canvas.getByRole('button', { name: 'پیش‌نمایش Word document.docx' }).click(); const preview = canvas.getByRole('region', { name: 'پیش‌نمایش Word پیوست' });
  await expect(preview.getByLabel('متن محدود Word')).toContainText('Sample local Word preview'); await expect(preview).toContainText('۶۰۰۰ نویسه');
  expect((await preview.getByLabel('متن محدود Word').innerText()).length).toBeLessThanOrEqual(6000); expect(await canvas.getByLabel('متن ساده نامه در بوم').innerText()).toBe(originalText);
  await preview.getByRole('button', { name: 'بستن پیش‌نمایش Word' }).click(); await expect(canvas.getByRole('button', { name: 'پیش‌نمایش Word document.docx' })).toBeFocused();
  await canvas.getByRole('button', { name: 'پیش‌نمایش Word broken.docx' }).click(); await expect(preview.getByRole('alert')).toContainText('خواندن DOCX ممکن نشد');
  await canvas.getByRole('button', { name: 'پیش‌نمایش Word large.docx' }).click(); await expect(preview.getByRole('alert')).toContainText('حداکثر ۲ مگابایت');
  expect(externals).toEqual([]);
});

test('XLSX preview shows limited sheets and literal formulas without changing the letter', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(160_000);
  const fs = await import('node:fs/promises'); const bytes = await fs.readFile('tests/e2e/fixtures/case-spreadsheet.xlsx');
  const externals = []; page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173/') && !request.url().startsWith('blob:')) externals.push(request.url()); });
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  await panel.locator('input[type=file]').setInputFiles([{ name: 'budget.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: bytes }, { name: 'bad.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('bad') }, { name: 'large.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) }, { name: 'old.xls', mimeType: 'application/octet-stream', buffer: Buffer.from('legacy') }]);
  await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click(); await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' }); const original = await canvas.getByLabel('متن ساده نامه در بوم').innerText();
  await canvas.getByRole('button', { name: 'پیش‌نمایش Excel budget.xlsx' }).click(); const preview = canvas.getByRole('region', { name: 'پیش‌نمایش Excel پیوست' });
  const table = preview.getByRole('table'); await expect(table).toContainText('آزمایش بودجه'); await expect(table).toContainText('42'); await expect(table).toContainText('=SUM(2,3)');
  await expect(preview).toContainText('فرمول‌ها به‌صورت متن'); await expect(preview).toContainText('بخشی از سلول‌ها'); await expect(preview).toContainText('برخی برگه‌ها');
  await expect(preview.getByRole('option')).toHaveCount(2); await preview.getByLabel('انتخاب برگه').selectOption({ label: 'دوم' }); await expect(table).toContainText('برگه دوم');
  expect(await canvas.getByLabel('متن ساده نامه در بوم').innerText()).toBe(original);
  await preview.getByRole('button', { name: 'بستن پیش‌نمایش Excel' }).click(); await expect(canvas.getByRole('button', { name: 'پیش‌نمایش Excel budget.xlsx' })).toBeFocused();
  await canvas.getByRole('button', { name: 'پیش‌نمایش Excel bad.xlsx' }).click(); await expect(preview.getByRole('alert')).toContainText('خواندن XLSX ممکن نشد');
  await canvas.getByRole('button', { name: 'پیش‌نمایش Excel large.xlsx' }).click(); await expect(preview.getByRole('alert')).toContainText('حداکثر ۲ مگابایت');
  await expect(canvas.getByRole('button', { name: 'پیش‌نمایش Excel old.xls' })).toHaveCount(0); expect(externals).toEqual([]);
});

test('temporary typed annotations stay separate and warn before leaving', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); let canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  const original = await canvas.getByLabel('متن ساده نامه در بوم').innerText(); await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click();
  await canvas.getByLabel('متن یادداشت موقت').fill('برای بررسی نمونه'); await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click();
  const list = canvas.getByLabel('یادداشت‌های موقت'); await expect(list).toContainText('برای بررسی نمونه');
  await list.getByRole('button', { name: 'ویرایش یادداشت ۱' }).click(); await canvas.getByLabel('متن یادداشت موقت').fill('متن ویرایش‌شده');
  await canvas.getByRole('button', { name: 'انتخاب محل روی برگه' }).click(); const schematic = canvas.getByRole('region', { name: 'برگه شماتیک یادداشت' }); const box = await schematic.boundingBox();
  await schematic.click({ position: { x: box.width * .2, y: box.height * .4 } }); await canvas.getByRole('button', { name: 'ثبت ویرایش موقت' }).click();
  await expect(list).toContainText('متن ویرایش‌شده'); await expect(schematic.getByRole('button', { name: 'ویرایش یادداشت ۱' })).toContainText('متن ویرایش‌شده'); const marker = await schematic.getByRole('button', { name: 'ویرایش یادداشت ۱' }).boundingBox(); expect(Math.abs((marker.x + marker.width / 2 - box.x) / box.width - .2)).toBeLessThan(.02);
  expect(await canvas.getByLabel('متن ساده نامه در بوم').innerText()).toBe(original);
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).click(); await expect(canvas).toHaveCount(0); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); await expect(canvas.getByLabel('یادداشت‌های موقت')).toContainText('متن ویرایش‌شده');
  page.once('dialog', d => d.dismiss()); await dialog.getByRole('button', { name: 'بستن جزئیات' }).click(); await expect(dialog).toBeVisible();
  page.once('dialog', d => d.dismiss()); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(canvas.getByLabel('یادداشت‌های موقت')).toContainText('متن ویرایش‌شده');
  page.once('dialog', d => d.accept()); await dialog.getByRole('button', { name: 'بستن جزئیات' }).click(); await expect(dialog).toHaveCount(0);
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click();
  await dialog.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); await expect(dialog.getByLabel('یادداشت‌های موقت')).toHaveCount(0);
});

test('typed schematic notes support touch-emulated controls', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap(); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').tap();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).tap(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').tap(); await canvas.getByLabel('متن یادداشت موقت').fill('یادداشت لمسی نمونه');
  await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).tap(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).tap();
  await expect(canvas.getByRole('region', { name: 'برگه شماتیک یادداشت' }).getByRole('button', { name: 'ویرایش یادداشت ۱' })).toContainText('یادداشت لمسی نمونه');
  page.once('dialog', d => d.accept()); await canvas.getByLabel('یادداشت‌های موقت').getByRole('button', { name: 'حذف یادداشت ۱' }).tap(); await expect(canvas.getByLabel('یادداشت‌های موقت')).toHaveCount(0);
});

test('pen layer draws, survives canvas toggling and can undo without altering typed notes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop mouse simulation; physical pens are not covered.'); test.setTimeout(150_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); let canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  const original = await canvas.getByLabel('متن ساده نامه در بوم').innerText(); await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click();
  await canvas.getByLabel('متن یادداشت موقت').fill('یادداشت تایپی مستقل'); await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click();
  await canvas.getByRole('button', { name: 'نوشتن با قلم یا ماوس' }).click(); await expect(canvas.getByRole('button', { name: 'انتخاب محل روی برگه' })).toBeDisabled();
  let surface = canvas.getByLabel('سطح قلم برگه شماتیک'); await surface.scrollIntoViewIfNeeded(); const box = await surface.boundingBox();
  for (const offset of [0, 35]) { await page.mouse.move(box.x + 60, box.y + 90 + offset); await page.mouse.down(); await page.mouse.move(box.x + 145, box.y + 115 + offset, { steps: 8 }); await page.mouse.up(); }
  await expect(surface.locator('polyline')).toHaveCount(2); expect((await surface.locator('polyline').first().getAttribute('points')).split(' ').length).toBeGreaterThan(2);
  await canvas.getByRole('button', { name: 'پایان نوشتن با قلم' }).click(); await canvas.getByRole('button', { name: 'بازگردانی آخرین خط قلم' }).click(); await expect(surface.locator('polyline')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).click(); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); surface = canvas.getByLabel('سطح قلم برگه شماتیک'); await expect(surface.locator('polyline')).toHaveCount(1);
  page.once('dialog', d => d.dismiss()); await canvas.getByRole('button', { name: 'پاک‌کردن همهٔ خط‌های قلم' }).click(); await expect(surface.locator('polyline')).toHaveCount(1);
  page.once('dialog', d => d.accept()); await canvas.getByRole('button', { name: 'پاک‌کردن همهٔ خط‌های قلم' }).click(); await expect(surface.locator('polyline')).toHaveCount(0);
  await expect(canvas.getByLabel('یادداشت‌های موقت')).toContainText('یادداشت تایپی مستقل'); expect(await canvas.getByLabel('متن ساده نامه در بوم').innerText()).toBe(original);
  page.once('dialog', d => d.dismiss()); await dialog.getByRole('button', { name: 'بستن جزئیات' }).click(); await expect(dialog).toBeVisible();
});

test('editable annotation templates never create a referral or overwrite without confirmation', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); await canvas.getByText('الگوهای آماده و قابل ویرایش').click();
  const templates = canvas.getByLabel('الگوهای آماده یادداشت'), field = canvas.getByLabel('متن یادداشت موقت');
  await templates.getByRole('button', { name: 'الگوی جناب آقا' }).click(); await expect(field).toBeFocused();
  await expect.poll(() => field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('[نام و نام خانوادگی]');
  await page.keyboard.insertText('خازن'); await expect(field).toHaveValue('جناب آقای خازن\nجهت اطلاع و اقدام');
  await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click();
  const list = canvas.getByLabel('یادداشت‌های موقت'); await expect(list).toContainText('جناب آقای خازن'); await expect(dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' })).toHaveCount(0);
  await list.getByRole('button', { name: 'ویرایش یادداشت ۱' }).click(); await field.fill('تغییر ثبت‌نشده');
  page.once('dialog', d => d.dismiss()); await templates.getByRole('button', { name: 'الگوی واحد محترم' }).click(); await expect(field).toHaveValue('تغییر ثبت‌نشده');
  page.once('dialog', d => d.accept()); await templates.getByRole('button', { name: 'الگوی واحد محترم' }).click();
  await expect.poll(() => field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('[نام واحد]');
  await page.keyboard.insertText('مالی'); await expect(list).toContainText('جناب آقای خازن');
  await canvas.getByRole('button', { name: 'ثبت ویرایش موقت' }).click(); await expect(list).toContainText('واحد محترم مالی'); await expect(list).toContainText('جهت اطلاع و اقدام وفق مقررات');
  await expect(dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' })).toHaveCount(0);
});

test('annotation templates are usable with touch-emulated controls', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap(); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').tap();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).tap(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').tap(); await canvas.getByText('الگوهای آماده و قابل ویرایش').tap();
  await canvas.getByRole('button', { name: 'الگوی مدیر محترم' }).tap(); const field = canvas.getByLabel('متن یادداشت موقت');
  await expect(field).toHaveValue('مدیر محترم [نام یا سمت]\nجهت اطلاع و اقدام'); await field.fill('مدیر محترم نمونه\nجهت اطلاع و اقدام');
  await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).tap(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).tap();
  await expect(canvas.getByRole('region', { name: 'برگه شماتیک یادداشت' }).getByRole('button', { name: 'ویرایش یادداشت ۱' })).toContainText('مدیر محترم نمونه');
});

test('a fictional destination and action remain a local unverified proposal', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); let canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').click();
  let destination = canvas.getByLabel('مقصد فرضی یادداشت'), action = canvas.getByLabel('اقدام پیشنهادی یادداشت');
  await destination.selectOption('person-a');
  page.once('dialog', d => d.dismiss()); await dialog.getByRole('button', { name: 'بستن جزئیات' }).click(); await expect(dialog).toBeVisible();
  await canvas.getByLabel('متن یادداشت موقت').fill('واحد مالی جهت اطلاع'); await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click();
  await expect(canvas.getByRole('button', { name: 'افزودن یادداشت موقت' })).toBeDisabled(); await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').click(); await expect(canvas.getByText('برای نگهداری پیشنهاد، مقصد و اقدام را هر دو انتخاب کنید؛ یا هر دو را خالی بگذارید.')).toBeVisible();
  await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').click(); await action.selectOption({ label: 'اطلاع و اقدام' }); const proposal = canvas.getByRole('region', { name: 'پیش‌نمایش پیشنهاد ارجاع فرضی' });
  await expect(proposal).toContainText('کارمند نمونه الف'); await expect(proposal).toContainText('تطابق با متن یادداشت بررسی نشده');
  await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click(); let list = canvas.getByLabel('یادداشت‌های موقت');
  await expect(list).toContainText('واحد مالی جهت اطلاع'); await expect(list).toContainText('کارمند نمونه الف'); await expect(list).toContainText('پیشنهاد محلی، نه ارجاع ثبت‌شده');
  await expect(dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).click(); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); list = canvas.getByLabel('یادداشت‌های موقت'); await expect(list).toContainText('کارمند نمونه الف');
  await list.getByRole('button', { name: 'ویرایش یادداشت ۱' }).click(); await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').click(); destination = canvas.getByLabel('مقصد فرضی یادداشت'); action = canvas.getByLabel('اقدام پیشنهادی یادداشت');
  await expect(destination).toHaveValue('person-a'); await expect(action).toHaveValue('اطلاع و اقدام');
  await canvas.getByLabel('متن یادداشت موقت').fill('متن متفاوت جدید'); await canvas.getByRole('button', { name: 'ثبت ویرایش موقت' }).click();
  await expect(list).toContainText('تطابق مقصد با متن بررسی نشده است'); await expect(list).toContainText('کارمند نمونه الف');
  await list.getByRole('button', { name: 'ویرایش یادداشت ۱' }).click(); await destination.selectOption(''); await action.selectOption(''); await canvas.getByRole('button', { name: 'ثبت ویرایش موقت' }).click();
  await expect(list).not.toContainText('پیشنهاد محلی، نه ارجاع ثبت‌شده'); await expect(list).toContainText('متن متفاوت جدید');
});

test('proposal review preserves separate destinations and flags unfinished edits', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(160_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  const review = canvas.getByLabel('جمع‌بندی پیشنهادهای فرضی'); await review.getByText('جمع‌بندی پیشنهادهای فرضی (۰)').click(); await expect(review).toContainText('هنوز پیشنهاد کاملی');
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').click();
  const field = canvas.getByLabel('متن یادداشت موقت'), target = canvas.getByLabel('مقصد فرضی یادداشت'), action = canvas.getByLabel('اقدام پیشنهادی یادداشت');
  await field.fill('پیشنهاد اول مستقل از نام مقصد'); await target.selectOption('person-a'); await action.selectOption({ label: 'اطلاع' });
  await expect(review.getByRole('status')).toContainText('فرم یادداشت تغییرات اعمال‌نشده دارد'); await expect(review).not.toContainText('پیشنهاد اول مستقل');
  await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click();
  await expect(review).toContainText('جمع‌بندی پیشنهادهای فرضی (۱)'); await expect(review).toContainText('پیشنهاد اول مستقل'); await expect(review.getByRole('status')).toHaveCount(0);
  await field.fill('پیشنهاد دوم برای همان مقصد'); await target.selectOption('person-a'); await action.selectOption({ label: 'اقدام' }); await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click();
  await expect(review).toContainText('جمع‌بندی پیشنهادهای فرضی (۲)'); await expect(review).toContainText('چند پیشنهاد وجود دارد'); await expect(review.getByLabel('فهرست پیشنهادهای محلی').locator('li')).toHaveCount(2);
  const notes = canvas.getByLabel('یادداشت‌های موقت'); await notes.getByRole('button', { name: 'ویرایش یادداشت ۱' }).click(); await field.fill('متن جدید اعمال‌نشده');
  await expect(review.getByRole('status')).toContainText('فرم یادداشت تغییرات اعمال‌نشده دارد'); await expect(review).toContainText('پیشنهاد اول مستقل'); await expect(review).not.toContainText('متن جدید اعمال‌نشده');
  await canvas.getByRole('button', { name: 'ثبت ویرایش موقت' }).click(); await expect(review).toContainText('متن جدید اعمال‌نشده'); await expect(review.getByRole('status')).toHaveCount(0);
  page.once('dialog', d => d.accept()); await notes.getByRole('button', { name: 'حذف یادداشت ۲' }).click(); await expect(review).toContainText('جمع‌بندی پیشنهادهای فرضی (۱)'); await expect(review).not.toContainText('چند پیشنهاد وجود دارد');
  await expect(review).toContainText('تطبیق داده نشده‌اند'); await expect(dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' })).toHaveCount(0);
});

test('proposal review is readable in the touch-emulated layout', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap(); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').tap();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).tap(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').tap(); await canvas.getByLabel('متن یادداشت موقت').fill('بررسی تلفنی'); await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').tap();
  await canvas.getByLabel('مقصد فرضی یادداشت').selectOption('person-a'); await canvas.getByLabel('اقدام پیشنهادی یادداشت').selectOption({ label: 'بررسی و اعلام نظر' });
  await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).tap(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).tap();
  const review = canvas.getByLabel('جمع‌بندی پیشنهادهای فرضی'); await review.getByText('جمع‌بندی پیشنهادهای فرضی (۱)').tap(); await expect(review).toContainText('بررسی تلفنی'); await expect(review).toContainText('کارمند نمونه الف');
  const mark = review.getByRole('checkbox', { name: 'بررسی دستی محلی یادداشت ۱' }); await mark.tap(); await expect(mark).toBeChecked(); await expect(review).toContainText('ارسال نشده');
});

test('manual review marks are local and reset on edits, ink and closing the canvas', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop mouse simulation.'); test.setTimeout(160_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); let canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await canvas.getByText('یادداشت و قلم روی شمای نامه · آزمایشی').click(); await canvas.getByLabel('متن یادداشت موقت').fill('برای بررسی نمونه'); await canvas.getByText('پیشنهاد مقصد و اقدام فرضی · اختیاری').click();
  await canvas.getByLabel('مقصد فرضی یادداشت').selectOption('person-a'); await canvas.getByLabel('اقدام پیشنهادی یادداشت').selectOption({ label: 'اطلاع و اقدام' });
  await canvas.getByRole('button', { name: 'انتخاب مرکز برگه' }).click(); await canvas.getByRole('button', { name: 'افزودن یادداشت موقت' }).click();
  let review = canvas.getByLabel('جمع‌بندی پیشنهادهای فرضی'); await review.getByText('جمع‌بندی پیشنهادهای فرضی (۱)').click(); let checkbox = review.getByRole('checkbox', { name: 'بررسی دستی محلی یادداشت ۱' });
  await checkbox.check(); await expect(review).toContainText('علامت بررسی محلی: ۱ از ۱ · ارسال نشده');
  await canvas.getByLabel('یادداشت‌های موقت').getByRole('button', { name: 'ویرایش یادداشت ۱' }).click(); await canvas.getByLabel('متن یادداشت موقت').fill('ویرایش ثبت‌نشده');
  await expect(checkbox).toBeDisabled(); await expect(checkbox).not.toBeChecked(); await expect(review.getByRole('status')).toContainText('اعمال‌نشده');
  await canvas.getByRole('button', { name: 'پاک‌کردن فرم' }).click(); await expect(checkbox).toBeEnabled(); await expect(checkbox).not.toBeChecked(); await checkbox.check();
  await canvas.getByRole('button', { name: 'نوشتن با قلم یا ماوس' }).click(); const surface = canvas.getByLabel('سطح قلم برگه شماتیک'); await surface.scrollIntoViewIfNeeded(); const box = await surface.boundingBox();
  await page.mouse.move(box.x + 60, box.y + 90); await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 100, { steps: 4 }); await page.mouse.up(); await expect(surface.locator('polyline')).toHaveCount(1); await expect(checkbox).not.toBeChecked();
  await canvas.getByRole('button', { name: 'پایان نوشتن با قلم' }).click(); await checkbox.check();
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).click(); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  review = canvas.getByLabel('جمع‌بندی پیشنهادهای فرضی'); await review.getByText('جمع‌بندی پیشنهادهای فرضی (۱)').click(); checkbox = review.getByRole('checkbox', { name: 'بررسی دستی محلی یادداشت ۱' });
  await expect(checkbox).not.toBeChecked(); await expect(review).toContainText('برای بررسی نمونه'); await expect(review).toContainText('ارسال نشده');
  await expect(dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' })).toHaveCount(0);
});
