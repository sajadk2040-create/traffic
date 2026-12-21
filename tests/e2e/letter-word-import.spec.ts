// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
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
