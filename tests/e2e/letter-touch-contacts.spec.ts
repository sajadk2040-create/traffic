// @ts-nocheck — touch emulation, not a physical mobile device.
import { test, expect } from '@playwright/test';

test('sender and copy suggestions can be selected in place with touch', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated mobile coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap(); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' }); await expect(sheet).toBeVisible();
  const sender = sheet.getByLabel('نام و سمت فرستنده روی برگه'); await sender.fill('دبیرخانه');
  const senderList = sheet.getByRole('listbox', { name: 'پیشنهاد فرستنده فرضی' }); await expect(senderList).toBeVisible(); await senderList.getByRole('option', { name: /دبیرخانه فرضی/ }).tap();
  await expect(sender).toHaveValue('دبیرخانه فرضی\nواحد سازمانی نمونه');
  const copy = sheet.getByLabel('متن رونوشت روی برگه'); await copy.fill('مسئول مالی');
  const copyList = sheet.getByRole('listbox', { name: 'پیشنهاد رونوشت فرضی' }); await expect(copyList).toBeVisible(); await copyList.getByRole('option', { name: /مسئول مالی فرضی/ }).tap();
  await expect(copy).toHaveValue(/مسئول مالی فرضی.*جهت استحضار/); await expect(sender).toHaveValue('دبیرخانه فرضی\nواحد سازمانی نمونه');
  const editor = sheet.locator('.letter-rich-content[contenteditable=true]'); const original = await editor.innerText(); await sheet.getByRole('button', { name: 'برای اضافه کردن گیرندگان اینجا تایپ کنید' }).tap(); await page.keyboard.insertText('کارمند نمونه الف');
  const recipientList = sheet.getByRole('listbox', { name: 'پیشنهاد گیرنده فرضی' }); await expect(recipientList).toBeVisible(); await recipientList.getByRole('option', { name: /کارمند نمونه الف/ }).tap(); await expect(editor).toContainText('کارمند نمونه الف'); await expect(editor).toContainText(original.trim());
});
