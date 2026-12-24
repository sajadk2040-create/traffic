// @ts-nocheck — Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
import { unzipSync, strFromU8 } from 'fflate';
import { readFile } from 'node:fs/promises';

test('a copy heading without content is omitted in preview and Word', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('متن آزمون');
  const copy = dialog.getByLabel('متن رونوشت روی برگه'); await copy.fill('رونوشت:  '); await dialog.getByText('پیش‌نمایش شماتیک تغییرات ثبت‌نشده').click();
  const preview = dialog.getByRole('region', { name: 'پیش‌نمایش شماتیک صفحه نمونه' }); await expect(preview.getByLabel('رونوشت فرضی')).toHaveCount(0); await expect(copy).toHaveValue('رونوشت:  ');
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click(); await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  await expect(dialog.getByText(/عنوان رونوشت بدون محتوای رونوشت در خروجی Word درج نشد/)).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'دریافت Word آزمایشی' }).click()]);
  const xml = strFromU8(unzipSync(new Uint8Array(await readFile(await download.path())))['word/document.xml']); expect(xml).not.toContain('رونوشت:'); expect(xml).toContain('متن آزمون');
  await copy.fill('رونوشت: گیرنده دستی'); await expect(preview.getByLabel('رونوشت فرضی')).toContainText('گیرنده دستی');
});
