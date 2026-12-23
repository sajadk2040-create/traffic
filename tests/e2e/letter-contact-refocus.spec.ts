// @ts-nocheck — Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('refocusing sender and copy keeps their fresh suggestions open', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop focus coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  const sender = sheet.getByLabel('نام و سمت فرستنده روی برگه'), copy = sheet.getByLabel('متن رونوشت روی برگه');
  await sender.fill('دبیرخانه'); const senderList = sheet.getByRole('listbox', { name: 'پیشنهاد فرستنده فرضی' }); await expect(senderList).toBeVisible();
  await sender.evaluate(el => { el.blur(); el.focus(); }); await page.waitForTimeout(200); await expect(senderList).toBeVisible(); await page.keyboard.press('Enter'); await expect(sender).toHaveValue('دبیرخانه فرضی\nواحد سازمانی نمونه');
  await copy.fill('مسئول مالی'); const copyList = sheet.getByRole('listbox', { name: 'پیشنهاد رونوشت فرضی' }); await expect(copyList).toBeVisible();
  await copy.evaluate(el => { el.blur(); el.focus(); }); await page.waitForTimeout(200); await expect(copyList).toBeVisible(); await page.keyboard.press('Enter'); await expect(copy).toHaveValue(/مسئول مالی فرضی.*جهت استحضار/);
});
