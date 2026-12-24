// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('manual page break is undoable, previewed as a marker and retained on save', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('hello world');
  await page.keyboard.press('Control+a'); await dialog.getByRole('tab', { name: 'درج' }).click();
  const insert = dialog.getByRole('button', { name: 'درج شکست صفحه دستی' }); await expect(insert).toBeDisabled();
  await editor.locator('p').first().evaluate(el => { const range = document.createRange(); range.setStart(el.firstChild, 5); range.collapse(true); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); document.dispatchEvent(new Event('selectionchange')); });
  await expect(insert).toBeEnabled(); await insert.click();
  const marker = editor.locator(':scope > .demo-page-break'); await expect(marker).toHaveCount(1);
  expect(await editor.evaluate(el => Array.from(el.children).map(node => node.classList.contains('demo-page-break') ? 'BREAK' : node.textContent))).toEqual(['hello', 'BREAK', ' world']);
  await page.keyboard.press('Control+z'); await expect(marker).toHaveCount(0); await expect(editor).toHaveText('hello world');
  await page.keyboard.press('Control+Shift+z'); await expect(marker).toHaveCount(1);
  await marker.click(); await page.keyboard.press('Backspace'); await expect(marker).toHaveCount(0);
  await page.keyboard.press('Control+z'); await expect(marker).toHaveCount(1);
  await editor.locator(':scope > p').last().click();
  await dialog.getByText('جدول', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'درج جدول سه در سه' }).click();
  await editor.locator('table th').first().click(); await expect(insert).toBeDisabled();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await expect(dialog.locator('.letter-rich-content .demo-page-break').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(editor.locator(':scope > .demo-page-break')).toHaveCount(1);
});
