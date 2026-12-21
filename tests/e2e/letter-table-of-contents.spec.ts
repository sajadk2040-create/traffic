// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('static contents insert in an empty main paragraph and remain editable', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('عنوان اول');
  await dialog.getByRole('tab', { name: 'قالب‌بندی' }).click();
  await dialog.locator('summary').filter({ hasText: 'بند و فاصله' }).first().click();
  const style = dialog.getByLabel('سبک بند در قالب‌بندی'); await style.selectOption('1');
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.insertText('عنوان دوم'); await style.selectOption('2');
  await dialog.getByRole('tab', { name: 'درج' }).click();
  const insert = dialog.getByRole('button', { name: 'درج فهرست مطالب ثابت' }); await expect(insert).toBeDisabled();
  await editor.locator('h2').click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await expect(insert).toBeEnabled();
  await insert.click();
  const title = editor.locator('p').filter({ hasText: 'فهرست مطالب' });
  await expect(title).toHaveCount(1); await expect(editor.locator('p').filter({ hasText: 'سطح ۱ — عنوان اول' })).toHaveCount(1);
  await expect(editor.locator('p').filter({ hasText: 'سطح ۲ — عنوان دوم' })).toHaveCount(1);
  await page.keyboard.press('Control+z'); await expect(title).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z'); await expect(title).toHaveCount(1);
  await editor.locator('h1').click(); await page.keyboard.press('Home'); await page.keyboard.insertText('تغییر ');
  await expect(editor.locator('p').filter({ hasText: 'سطح ۱ — عنوان اول' })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(title).toHaveCount(1); await expect(editor.locator('p').filter({ hasText: 'سطح ۲ — عنوان دوم' })).toHaveCount(1);
});
