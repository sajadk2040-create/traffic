// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('format tab preserves the selection and uses existing undoable formatting', async ({ page }, testInfo) => {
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
  await editor.click(); await page.keyboard.press('Control+a');
  await dialog.getByRole('tab', { name: 'قالب‌بندی' }).click();
  await dialog.locator('[role=tabpanel]:visible summary').filter({ hasText: 'متن' }).first().click();
  const text = dialog.getByRole('group', { name: 'قالب‌بندی متن' });
  await text.getByRole('button', { name: 'درشت' }).click();
  await expect(editor.locator('strong').first()).toBeVisible();
  await page.keyboard.press('Control+z'); await expect(editor.locator('strong')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z'); await expect(editor.locator('strong').first()).toBeVisible();
  await dialog.locator('[role=tabpanel]:visible summary').filter({ hasText: 'بند و فاصله' }).click();
  await dialog.getByLabel('فاصله خطوط در قالب‌بندی بند').selectOption('1.5');
  await expect(editor.locator('p').first()).toHaveCSS('line-height', /.+/);
  expect(await editor.locator('p').first().evaluate(el => el.style.lineHeight)).toBe('1.5');
  await dialog.getByRole('tab', { name: 'خانه' }).click();
  await dialog.locator('[role=tabpanel]:visible summary').filter({ hasText: 'متن و بند' }).click();
  await expect(dialog.getByLabel('فاصله خطوط بند انتخاب‌شده')).toHaveValue('1.5');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  expect(await editor.locator('p').first().evaluate(el => el.style.lineHeight)).toBe('1.5');
  await expect(editor.locator('strong').first()).toBeVisible();
});
