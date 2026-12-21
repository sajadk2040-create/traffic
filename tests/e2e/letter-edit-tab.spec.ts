// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('edit tab shortcut opens search, replace all is undoable and selection is scoped', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await expect(editor).toBeVisible();
  await editor.click(); await page.keyboard.press('Control+h');
  await expect(dialog.getByRole('tab', { name: 'ویرایش' })).toHaveAttribute('aria-selected', 'true');
  const query = dialog.getByLabel('عبارت جست‌وجو');
  await expect(query).toBeFocused();
  await query.fill('ساختگی');
  const highlights = editor.locator('.letter-search-match');
  await expect(highlights.first()).toBeVisible();
  await dialog.getByLabel('جایگزین', { exact: true }).fill('آزمایشی');
  await dialog.getByRole('button', { name: 'جایگزینی همه' }).click();
  await expect(editor).toContainText('آزمایشی');
  await page.keyboard.press('Control+z'); await expect(editor).toContainText('ساختگی');
  await page.keyboard.press('Control+Shift+z'); await expect(editor).toContainText('آزمایشی');
  await dialog.getByRole('tab', { name: 'خانه' }).click();
  await expect(highlights).toHaveCount(0);
  await editor.click(); await page.keyboard.press('Control+h');
  await expect(query).toHaveValue('ساختگی'); await expect(query).toBeFocused();
  await page.keyboard.press('Escape'); await expect(query).not.toBeVisible();
  await dialog.getByRole('button', { name: 'انتخاب همه متن و محتوای ویرایشگر' }).click();
  expect(await editor.evaluate(() => window.getSelection()?.toString())).toContain('آزمایشی');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(editor).toContainText('آزمایشی');
});
