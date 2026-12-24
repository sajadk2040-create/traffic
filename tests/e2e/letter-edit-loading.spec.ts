// @ts-nocheck — Executed by Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('edit waits for the letter before displaying metadata', async ({ page }, testInfo) => {
  // This test checks the editor, not the catalog's separate mobile navigation.
  test.skip(testInfo.project.name === 'mobile-rtl', 'This desktop test does not exercise mobile navigation.');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(/LetterRichTextDemo.*\.(?:js|tsx)(?:\?.*)?$/, async route => { await gate; await route.continue(); });
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'در حال آماده‌سازی ویرایشگر نامه' })).toBeVisible();
  await expect(dialog.getByText('اطلاعات نامه، پیوست‌ها و سوابق')).toHaveCount(0);
  release();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await expect(editor).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'برگه ویرایش نامه' })).toBeFocused();
  const rect = await editor.boundingBox();
  expect(rect?.y).toBeGreaterThanOrEqual(0);
  expect(rect?.y).toBeLessThan(testInfo.project.use.viewport.height);
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' آزمون ویرایش');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(editor).toContainText('آزمون ویرایش');
  await dialog.getByText('اطلاعات نامه، پیوست‌ها و سوابق').click();
  await expect(dialog.locator('details').filter({ hasText: 'اطلاعات نامه، پیوست‌ها و سوابق' }).first()).toHaveAttribute('open', '');
});
