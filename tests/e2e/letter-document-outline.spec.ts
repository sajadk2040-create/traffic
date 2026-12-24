// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('outline tracks heading styles, navigates and updates with history and save', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('عنوان نخست');
  await dialog.getByRole('tab', { name: 'قالب‌بندی' }).click();
  await dialog.locator('summary').filter({ hasText: 'بند و فاصله' }).first().click();
  const style = dialog.getByLabel('سبک بند در قالب‌بندی'); await style.selectOption('1');
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.insertText('عنوان دوم'); await style.selectOption('2');
  await dialog.getByRole('tab', { name: 'نمایش' }).click(); await dialog.getByText('نمای کلی عنوان‌ها', { exact: true }).click();
  const outline = dialog.getByRole('navigation', { name: 'نمای کلی عنوان‌های نامه' });
  await expect(outline.getByRole('button')).toHaveCount(2);
  await expect(outline.getByRole('button').nth(0)).toHaveAccessibleName(/سطح ۱: عنوان نخست/);
  await expect(outline.getByRole('button').nth(1)).toHaveAccessibleName(/سطح ۲: عنوان دوم/);
  await outline.getByRole('button').nth(0).click(); await expect(editor).toBeFocused();
  expect(await page.evaluate(() => window.getSelection().anchorNode.parentElement.closest('h1')?.textContent)).toBe('عنوان نخست');
  await page.keyboard.insertText('جدید '); await expect(outline.getByRole('button').nth(0)).toContainText('جدید عنوان نخست');
  await page.keyboard.press('Control+z'); await expect(outline.getByRole('button').nth(0)).not.toContainText('جدید');
  await page.keyboard.press('Control+Shift+z'); await expect(outline.getByRole('button').nth(0)).toContainText('جدید');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await dialog.getByRole('tab', { name: 'نمایش' }).click(); await dialog.getByText('نمای کلی عنوان‌ها', { exact: true }).click();
  await expect(outline.getByRole('button')).toHaveCount(2); await expect(outline.getByRole('button').nth(0)).toContainText('جدید');
});
