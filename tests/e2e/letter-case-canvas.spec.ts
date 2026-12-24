// @ts-nocheck — Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('case canvas displays saved letter links and supports zoom and navigation', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' }); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' شماره 123');
  await dialog.getByRole('listbox', { name: 'پیشنهاد نامه فرضی' }).getByRole('option', { name: /درخواست بررسی خرید خدمات/ }).click();
  await dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' }).getByRole('button', { name: 'افزودن به پیوست' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).click(); const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await expect(canvas.getByRole('article', { name: 'نامه مرکزی' })).toContainText('پیش‌نویس فرضی درخواست');
  await expect(canvas).toContainText('پیوست نامه'); await expect(canvas).toContainText('اتصال معتبر در متن: ۱');
  await expect(canvas.getByText('۱۰۰٪')).toBeVisible(); await canvas.getByRole('button', { name: 'بزرگ‌نمایی بوم' }).click(); await expect(canvas.getByText('۱۱۰٪')).toBeVisible();
  await canvas.getByRole('button', { name: 'مرکز بوم' }).click(); await expect(canvas.getByText('۱۰۰٪')).toBeVisible();
  const viewport = canvas.getByRole('region', { name: 'نمای قابل پیمایش بوم نامه' }); const before = await viewport.evaluate(el => el.scrollLeft);
  await canvas.getByRole('button', { name: 'چپ', exact: true }).click(); expect(await viewport.evaluate(el => el.scrollLeft)).toBeLessThan(before);
  await canvas.getByRole('button', { name: 'باز کردن نامه مرتبط' }).click(); await expect(dialog).toHaveCount(0); await expect(page.getByRole('dialog', { name: 'نامه فرضی درخواست بررسی خرید' })).toBeVisible();
});


test('case canvas works in a touch-emulated layout with sample attachments', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap();
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').tap();
  await page.locator('tbody tr').filter({ hasText: 'نامه فرضی درخواست بررسی خرید' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'نامه فرضی درخواست بررسی خرید' }); await dialog.getByRole('button', { name: 'نمایش بوم پرونده نامه' }).tap();
  const canvas = dialog.getByRole('region', { name: 'بوم پرونده نامه' });
  await expect(canvas).toContainText('گزارش فرضی.pdf'); await expect(canvas).toContainText('تصویر فرضی.jpg'); await expect(canvas).toContainText('سابقه ارجاع فرضی');
  await canvas.getByRole('button', { name: 'کوچک‌نمایی بوم' }).tap(); await expect(canvas.getByText('۹۰٪')).toBeVisible();
  await canvas.getByRole('button', { name: 'راست', exact: true }).tap();
  await dialog.getByRole('button', { name: 'بستن بوم پرونده نامه' }).tap(); await expect(canvas).toHaveCount(0);
});
