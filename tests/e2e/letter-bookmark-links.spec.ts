// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';

test('bookmark links navigate, retain identity and do not retarget a recreated marker', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard and pointer coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('عبارت پیوند');
  await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('نشانه‌های متن', { exact: true }).first().click();
  const name = dialog.getByLabel('نام نشانه'); await name.fill('مقصد'); await dialog.getByRole('button', { name: 'افزودن نشانه در مکان‌نما' }).click();
  const marker = editor.locator('[data-demo-bookmark="مقصد"]'); await expect(marker).toHaveCount(1);
  await editor.locator('p').first().evaluate(el => { const text = [...el.childNodes].find(node => node.nodeType === 3 && node.textContent.includes('عبارت')); const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 5); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); document.dispatchEvent(new Event('selectionchange')); });
  await dialog.getByRole('button', { name: 'پیوند متن انتخابی به نشانه مقصد' }).click();
  const link = editor.locator('[data-demo-bookmark-link]'); await expect(link).toHaveText('عبارت'); const id = await link.getAttribute('data-demo-bookmark-link'); expect(id).toMatch(/^bm_[a-f0-9]{32}$/);
  await page.keyboard.press('Control+z'); await expect(link).toHaveCount(0); await page.keyboard.press('Control+Shift+z'); await expect(link).toHaveCount(1);
  await link.click({ modifiers: ['Control'] }); await expect(editor).toBeFocused();
  await link.click(); await dialog.getByRole('button', { name: 'رفتن به مقصد پیوند' }).click();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click();
  await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'دریافت Word آزمایشی' }).click()]);
  const xml = strFromU8(unzipSync(new Uint8Array(await readFile(await download.path())))['word/document.xml']);
  expect(xml).toContain('w:name="LetterMark_1"'); expect(xml).toContain('w:anchor="LetterMark_1"');

  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  const preview = dialog.locator('.letter-rich-content:not([contenteditable=true])'), previewLink = preview.getByRole('link', { name: 'رفتن به نشانه: عبارت' }); await expect(previewLink).toBeVisible();
  await page.evaluate(() => { const old = HTMLElement.prototype.scrollIntoView; HTMLElement.prototype.scrollIntoView = function (...args) { if (this.matches?.('[data-demo-bookmark]')) window.__bookmarkScrolled = true; return old.apply(this, args); }; });
  await previewLink.focus(); await page.keyboard.press('Enter'); expect(await page.evaluate(() => window.__bookmarkScrolled)).toBe(true);
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('نشانه‌های متن', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'حذف نشانه مقصد' }).click(); await expect(marker).toHaveCount(0);
  await expect(dialog.getByText(/مقصد پیوند پیدا نشد یا تکراری است/)).toBeVisible();
  await editor.locator('p').first().click(); await page.keyboard.press('End'); await name.fill('مقصد'); await dialog.getByRole('button', { name: 'افزودن نشانه در مکان‌نما' }).click();
  await expect(marker).toHaveCount(1); await expect(dialog.getByText(/مقصد پیوند پیدا نشد یا تکراری است/)).toBeVisible(); await expect(link).toHaveAttribute('data-demo-bookmark-link', id);
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click();
  await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  await expect(dialog.getByText(/پیوندهای متن به نشانه در Word منتقل نمی‌شوند/)).toBeVisible();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  const staleLink = dialog.locator('.letter-rich-content:not([contenteditable=true]) [data-demo-bookmark-link]');
  await expect(staleLink).toHaveClass(/demo-bookmark-link-invalid/); await expect(staleLink).not.toHaveAttribute('role', 'link');
});

test('copying a marker does not duplicate its identity', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop clipboard coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click(); await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' }); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('عبارت پیوند');
  await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('نشانه‌های متن', { exact: true }).first().click();
  await dialog.getByLabel('نام نشانه').fill('مقصد'); await dialog.getByRole('button', { name: 'افزودن نشانه در مکان‌نما' }).click();
  await editor.locator('p').first().evaluate(el => { const text = [...el.childNodes].find(node => node.nodeType === 3 && node.textContent.includes('عبارت')); const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 5); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); document.dispatchEvent(new Event('selectionchange')); });
  await dialog.getByRole('button', { name: 'پیوند متن انتخابی به نشانه مقصد' }).click();
  const marker = editor.locator('[data-demo-bookmark="مقصد"]'), link = editor.locator('[data-demo-bookmark-link]');
  await marker.click(); await page.keyboard.press('Control+c'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('End'); await page.keyboard.press('Control+v');
  await expect(marker).toHaveCount(2); await expect(dialog.getByText(/مقصد پیوند پیدا نشد یا تکراری است/)).toHaveCount(0);
  await link.click({ modifiers: ['Control'] }); await expect(editor).toBeFocused();
});
