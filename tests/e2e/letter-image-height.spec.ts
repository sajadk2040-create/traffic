// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
const oldFile = { name: 'old.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAADIAQMAAAD82yWhAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEWt2Ob///9KyreRAAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFQYDCY9ATz0AAAAhSURBVGje7cExAQAAAMKg9U9tDQ+gAAAAAAAAAAAAgBcDJ9gAAZxAaBEAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjFUMDY6MDM6MDkrMDA6MDDLoCGeAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTIxVDA2OjAzOjA5KzAwOjAwuv2ZIgAAAABJRU5ErkJggg==', 'base64') };

test('proportional flow image height validates, supports history and guards floating images', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('تصویر در متن', { exact: true }).click();
  await dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles(oldFile);
  await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('اندازه آزمایش'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const image = dialog.locator('img[alt="اندازه آزمایش"]'); await expect(image).toBeVisible(); await image.click();
  const width = dialog.getByLabel('ارتفاع تصویر در جریان متن'), save = dialog.getByRole('button', { name: 'ثبت ارتفاع تصویر' });
  await expect(width).toHaveValue('160'); await width.fill('۲۴۱'); await expect(save).toBeDisabled(); await width.fill('۱۵۰'); await expect(save).toBeEnabled(); await save.click();
  await expect(image).toHaveCSS('width', '300px'); await page.keyboard.press('Control+z'); await expect(image).toHaveCSS('width', '320px');
  await page.keyboard.press('Control+Shift+z'); await expect(image).toHaveCSS('width', '300px');
  await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click(); await expect(width).toBeDisabled(); await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: 'بازگشت تصویر به جریان متن' }).click(); await expect(width).toBeEnabled();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(image).toHaveCSS('width', '300px');
});

test('proportional height draft never transfers to a different selected image', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(90_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('تصویر در متن', { exact: true }).click();
  const file = dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]'), alt = dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری');
  await file.setInputFiles(oldFile); await alt.fill('اول'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const first = dialog.locator('img[alt="اول"]'); await expect(first).toBeVisible();
  await dialog.locator('.letter-rich-content[contenteditable=true] p').first().click();
  await file.setInputFiles(oldFile); await alt.fill('دوم'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const second = dialog.locator('img[alt="دوم"]'); await expect(second).toBeVisible();
  await first.click(); const width = dialog.getByLabel('ارتفاع تصویر در جریان متن'), save = dialog.getByRole('button', { name: 'ثبت ارتفاع تصویر' });
  await expect(width).toHaveValue('160'); await width.fill('۲۰۰'); await second.click(); await expect(width).toHaveValue('160'); await expect(save).toBeDisabled();
  await width.fill('۱۲۵'); await save.click(); await expect(second).toHaveCSS('width', '250px'); await expect(first).toHaveCSS('width', '320px');
});

const wideFile = { name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAyAAAAGQAQMAAABs65Z3AAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEWHzuv////xNys+AAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFRQwMtWCtDcAAAA+SURBVHja7cExAQAAAMKg9U9tDQ+gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPg2d0AABi1/DLQAAACV0RVh0ZGF0ZTpjcmVhdGUAMjAyNi0xMi0yMVQyMDo0ODo1MCswMDowMB9q+SwAAAAldEVYdGRhdGU6bW9kaWZ5ADIwMjYtMTItMjFUMjA6NDg6NTArMDA6MDBuN0GQAAAAAElFTkSuQmCC', 'base64') };

test('restore browser intrinsic size with bounds, history and floating guard', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(90_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click(); await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('تصویر در متن', { exact: true }).click();
  const file = dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]');
  await file.setInputFiles(wideFile); await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('تصویر بزرگ'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const image = dialog.locator('img[alt="تصویر بزرگ"]'); await expect(image).toBeVisible(); await image.click();
  const restore = dialog.getByRole('button', { name: 'بازگرداندن اندازه اصلی تصویر در جریان متن' });
  await expect(dialog.getByText(/عرض اصلی خارج از محدوده/)).toBeVisible(); await restore.click(); await expect(image).toHaveCSS('width', '480px');
  await page.keyboard.press('Control+z'); await expect(image).toHaveCSS('width', '320px'); await page.keyboard.press('Control+Shift+z'); await expect(image).toHaveCSS('width', '480px');
  await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click(); await expect(restore).toBeDisabled();
  await dialog.getByRole('button', { name: 'بازگشت تصویر به جریان متن' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(image).toHaveCSS('width', '480px');
});
