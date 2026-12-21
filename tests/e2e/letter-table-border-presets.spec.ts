// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('border presets apply to a selected range, respect history and reject merged tables', async ({ page }, testInfo) => {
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
  const table = editor.locator('table'), cells = table.locator('th,td');
  await dialog.getByRole('tab', { name: 'جدول جاری' }).click();
  await dialog.getByRole('button', { name: 'انتخاب کل جدول' }).click();
  await expect(table.locator('.selectedCell')).toHaveCount(9);
  const outer = dialog.getByRole('button', { name: 'خطوط بیرونی محدوده انتخاب‌شده' });
  const values = () => cells.evaluateAll(elements => elements.map(el => el.getAttribute('data-demo-cell-edges')));
  await expect(outer).toBeEnabled(); await outer.click();
  expect(await values()).toEqual(['1001', '1000', '1100', '0001', '0000', '0100', '0011', '0010', '0110']);
  await expect(table.locator('.selectedCell')).toHaveCount(9);
  await page.keyboard.press('Control+z'); expect(await values()).toEqual(Array(9).fill(null));
  await page.keyboard.press('Control+Shift+z'); expect((await values())[4]).toBe('0000');
  await dialog.getByRole('button', { name: 'خطوط داخلی محدوده انتخاب‌شده' }).click();
  expect(await values()).toEqual(['0110', '0111', '0011', '1110', '1111', '1011', '1100', '1101', '1001']);
  await dialog.getByRole('combobox', { name: 'رنگ خط خانه‌های انتخاب‌شده' }).selectOption('blue');
  await expect(cells.nth(4)).toHaveAttribute('data-demo-cell-border-color', 'blue');
  await dialog.getByRole('button', { name: 'ادغام خانه‌های انتخاب‌شده' }).click();
  await expect(outer).toBeDisabled();
  await page.keyboard.press('Control+z'); await expect(outer).toBeEnabled();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(cells.nth(4)).toHaveAttribute('data-demo-cell-edges', '1111');
  await expect(cells.nth(4)).toHaveAttribute('data-demo-cell-border-color', 'blue');
});
