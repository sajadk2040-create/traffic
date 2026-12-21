// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('bookmarks support insertion, navigation, history and local save', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await editor.locator('p').first().click();
  await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('نشانه‌های متن', { exact: true }).first().click();
  const name = dialog.getByLabel('نام نشانه'); await name.fill('آغاز');
  await dialog.getByRole('button', { name: 'افزودن نشانه در مکان‌نما' }).click();
  await expect(editor.locator('[data-demo-bookmark="آغاز"]')).toHaveCount(1);
  await page.keyboard.press('Control+z'); await expect(editor.locator('[data-demo-bookmark]')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z'); await expect(editor.locator('[data-demo-bookmark]')).toHaveCount(1);
  await name.fill('آغاز'); await expect(dialog.getByRole('button', { name: 'افزودن نشانه در مکان‌نما' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'رفتن به نشانه آغاز' }).click(); await expect(editor).toBeFocused();
  await dialog.getByRole('button', { name: 'حذف نشانه آغاز' }).click(); await expect(editor.locator('[data-demo-bookmark]')).toHaveCount(0);
  await editor.focus(); await page.keyboard.press('Control+z'); await expect(editor.locator('[data-demo-bookmark]')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(editor.locator('[data-demo-bookmark="آغاز"]')).toHaveCount(1);
});
