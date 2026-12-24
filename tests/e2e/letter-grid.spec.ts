// @ts-nocheck — Executed by Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('page grid is an independent local display preference', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'This desktop test does not exercise mobile navigation.');
  async function openDraft() {
    await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
    await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
    await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
    const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
    await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
    await expect(dialog.locator('.letter-rich-content[contenteditable=true]')).toBeVisible();
    return dialog;
  }
  await page.goto('/');
  let dialog = await openDraft();
  await dialog.getByRole('tab', { name: 'نمایش', exact: true }).click();
  const toggle = dialog.getByLabel('گرید صفحه');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  const grid = dialog.locator('.letter-paper-grid');
  await expect(grid).toHaveAttribute('aria-hidden', 'true');
  await expect(grid).toHaveCSS('pointer-events', 'none');
  await expect(grid).toHaveCSS('background-size', /2\.38095% 1\.6835/);
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' آزمایش');
  await expect(editor).toContainText('آزمایش');
  await dialog.getByRole('tab', { name: 'چیدمان صفحه' }).click();
  await dialog.getByText('تنظیم صفحه نمونه، سربرگ و پانوشت').click();
  await dialog.getByLabel('جهت کاغذ').selectOption('landscape');
  await expect(grid).toHaveCSS('background-size', /1\.6835% 2\.38095/);
  await page.reload();
  dialog = await openDraft();
  await dialog.getByRole('tab', { name: 'نمایش', exact: true }).click();
  await expect(dialog.getByLabel('گرید صفحه')).toBeChecked();
  await dialog.getByLabel('خط‌کش‌ها').uncheck();
  await dialog.getByLabel('خطوط حاشیه').uncheck();
  await expect(dialog.locator('.letter-paper-grid')).toHaveCount(1);
  await dialog.getByLabel('گرید صفحه').uncheck();
  await expect(dialog.locator('.letter-paper-grid')).toHaveCount(0);
});
