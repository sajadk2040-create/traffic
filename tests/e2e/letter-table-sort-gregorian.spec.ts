// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('Gregorian table sort respects century leap rules and blocks invalid dates', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('جدول', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'درج جدول سه در سه' }).click();
  const rows = editor.locator('table tr');
  for (const [row, col, value] of [[0, 0, 'تاریخ'], [1, 0, '۲۰۲۵/۰۱/۰۱'], [1, 1, 'نوروز'], [2, 0, '۲۰۲۴-۰۲-۲۹'], [2, 1, 'کبیسه']]) {
    await rows.nth(row).locator('th,td').nth(col).click(); await page.keyboard.insertText(value);
  }
  await rows.nth(1).locator('td').first().click();
  await dialog.getByRole('tab', { name: 'جدول جاری' }).click();
  const mode = dialog.getByRole('combobox', { name: 'روش مرتب‌سازی جدول' }); await mode.selectOption('gregorian');
  const ascending = dialog.getByRole('button', { name: 'مرتب‌سازی صعودی جدول بر اساس ستون جاری' });
  await expect(ascending).toBeEnabled(); await ascending.click();
  await expect(rows.nth(1).locator('td').first().locator('p')).toHaveText('۲۰۲۴-۰۲-۲۹');
  await expect(rows.nth(1).locator('td').nth(1).locator('p')).toHaveText('کبیسه');
  await page.keyboard.press('Control+z'); await expect(rows.nth(1).locator('td').first().locator('p')).toHaveText('۲۰۲۵/۰۱/۰۱');
  await page.keyboard.press('Control+Shift+z'); await expect(rows.nth(1).locator('td').first().locator('p')).toHaveText('۲۰۲۴-۰۲-۲۹');
  await dialog.getByRole('button', { name: 'مرتب‌سازی نزولی جدول بر اساس ستون جاری' }).click();
  const first = rows.nth(1).locator('td').first().locator('p'); await expect(first).toHaveText('۲۰۲۵/۰۱/۰۱');
  await first.evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); document.dispatchEvent(new Event('selectionchange')); });
  await page.keyboard.insertText('1900-02-29'); await expect(ascending).toBeDisabled();
  await expect(dialog.getByRole('status').filter({ hasText: 'تاریخ میلادی معتبر نیست' })).toBeVisible();
  await mode.selectOption('text'); await expect(ascending).toBeEnabled();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(rows.nth(1).locator('td').first().locator('p')).toHaveText('1900-02-29');
});
