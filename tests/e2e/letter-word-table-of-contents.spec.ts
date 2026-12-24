// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('Word TOC marker is undoable and exports a dirty updateable field', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('عنوان اصلی');
  await dialog.getByRole('tab', { name: 'قالب‌بندی' }).click(); await dialog.locator('summary').filter({ hasText: 'بند و فاصله' }).first().click();
  await dialog.getByLabel('سبک بند در قالب‌بندی').selectOption('1'); await dialog.getByRole('tab', { name: 'درج' }).click();
  const insert = dialog.getByRole('button', { name: 'درج فهرست پویای Word' }); await expect(insert).toBeDisabled();
  await editor.locator('h1').click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await expect(insert).toBeEnabled();
  await insert.click(); const marker = editor.locator('.demo-word-toc'); await expect(marker).toHaveCount(1);
  await page.keyboard.press('Control+z'); await expect(marker).toHaveCount(0); await page.keyboard.press('Control+Shift+z'); await expect(marker).toHaveCount(1);
  await marker.click(); await page.keyboard.press('Backspace'); await expect(marker).toHaveCount(0); await page.keyboard.press('Control+z'); await expect(marker).toHaveCount(1);
  await dialog.getByRole('tab', { name: 'نمایش' }).click(); await dialog.getByText('نمای کلی عنوان‌ها', { exact: true }).click();
  await expect(dialog.getByRole('navigation', { name: 'نمای کلی عنوان‌های نامه' }).getByRole('button')).toHaveCount(1);
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click();
  await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click(); const download = dialog.getByRole('button', { name: 'دریافت Word آزمایشی' });
  await expect(download).toBeEnabled(); await expect(dialog.getByText(/فهرست پویا به‌صورت میدان Word/)).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
  const { readFile } = await import('node:fs/promises'); const { unzipSync, strFromU8 } = await import('fflate');
  const zip = unzipSync(await readFile(await file.path())), xml = strFromU8(zip['word/document.xml']), settings = strFromU8(zip['word/settings.xml']);
  expect(xml).toContain('TOC \\h \\o &quot;1-3&quot;'); expect(xml).toContain('w:fldCharType="begin" w:dirty="true"');
  expect(xml).toContain('برای نمایش فهرست'); expect(xml).toContain('عنوان اصلی'); expect(settings).toContain('<w:updateFields/>');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.locator('.letter-rich-content .demo-word-toc').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(marker).toHaveCount(1);
});
