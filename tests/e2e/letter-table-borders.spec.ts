// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('cell border color and style apply to selected range, history and save', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop pointer and keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await expect(editor).toBeVisible();
  await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('جدول', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'درج جدول سه در سه' }).click();
  const table = editor.locator('table');
  await dialog.getByRole('tab', { name: 'جدول جاری' }).click();
  await dialog.getByRole('button', { name: 'انتخاب ردیف جاری' }).click();
  const cells = table.locator('tr').first().locator('th,td');
  await expect(table.locator('.selectedCell')).toHaveCount(3);
  await dialog.getByRole('combobox', { name: 'رنگ خط خانه‌های انتخاب‌شده' }).selectOption('blue');
  for (let i = 0; i < 3; i++) await expect(cells.nth(i)).toHaveAttribute('data-demo-cell-border-color', 'blue');
  await dialog.getByRole('combobox', { name: 'نوع خط خانه‌های انتخاب‌شده' }).selectOption('dashed');
  await expect(cells.nth(1)).toHaveAttribute('data-demo-cell-border-style', 'dashed');
  await page.keyboard.press('Control+z');
  await expect(cells.nth(1)).not.toHaveAttribute('data-demo-cell-border-style');
  await page.keyboard.press('Control+Shift+z');
  await expect(cells.nth(1)).toHaveAttribute('data-demo-cell-border-style', 'dashed');
  await cells.nth(1).click({ button: 'right' });
  const menu = dialog.getByRole('dialog', { name: 'تنظیمات جدول' });
  await menu.getByRole('combobox', { name: 'نوع خط خانه در تنظیمات جدول' }).selectOption('dotted');
  for (let i = 0; i < 3; i++) await expect(cells.nth(i)).toHaveAttribute('data-demo-cell-border-style', 'dotted');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(cells.nth(1)).toHaveAttribute('data-demo-cell-border-color', 'blue');
  await expect(cells.nth(1)).toHaveAttribute('data-demo-cell-border-style', 'dotted');
});
