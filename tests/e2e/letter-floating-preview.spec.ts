// @ts-nocheck — Executed by Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('page preview preserves floating image position and hides edit controls', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop pointer and keyboard coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('تصویر در متن', { exact: true }).click();
  await dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') });
  await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('پیش‌نمایش شناور');
  await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const editorPage = dialog.locator('.letter-ruler-page').first();
  const image = editorPage.locator('img[alt="پیش‌نمایش شناور"]');
  await image.click();
  await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click();
  const move = dialog.getByRole('button', { name: 'جابه‌جایی تصویر شناور' });
  await move.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowDown');
  await dialog.getByText('پیش‌نمایش شماتیک تغییرات ثبت‌نشده', { exact: true }).click();
  const livePreview = dialog.getByRole('region', { name: 'پیش‌نمایش شماتیک صفحه نمونه' });
  const liveImage = livePreview.locator('img[alt="پیش‌نمایش شناور"]');
  const matchLive = async () => {
    await expect.poll(async () => {
      const a = await editorPage.locator('.letter-ruler-overlay').boundingBox(), b = await livePreview.locator('.letter-ruler-overlay').boundingBox();
      const i = await image.boundingBox(), j = await liveImage.boundingBox();
      if (!a || !b || !i || !j) return false;
      return Math.abs((i.x - a.x) / a.width - (j.x - b.x) / b.width) < .005 && Math.abs((i.y - a.y) / a.height - (j.y - b.y) / b.height) < .005 && Math.abs(i.width / a.width - j.width / b.width) < .005 && Math.abs(i.height / a.height - j.height / b.height) < .005;
    }).toBe(true);
  };
  await matchLive();
  await dialog.getByRole('tab', { name: 'چیدمان صفحه' }).click();
  await dialog.getByText('تنظیم صفحه نمونه، سربرگ و پانوشت', { exact: true }).click();
  await dialog.getByLabel('اندازه کاغذ').selectOption('A5');
  await matchLive();
  await dialog.getByLabel('جهت کاغذ').selectOption('landscape');
  await matchLive();
  const sheet = await dialog.locator('.letter-ruler-overlay').first().boundingBox(), img = await image.boundingBox();
  if (!sheet || !img) throw new Error('Missing editor sheet or image');
  const expected = { x: (img.x - sheet.x) / sheet.width, y: (img.y - sheet.y) / sheet.height, w: img.width / sheet.width, h: img.height / sheet.height };
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  const preview = dialog.getByRole('region', { name: 'پیش‌نمایش شماتیک صفحه نمونه' });
  const previewImage = preview.locator('img[alt="پیش‌نمایش شناور"]');
  await expect(preview.locator('.demo-resizable-image.is-floating')).toBeVisible();
  await expect.poll(async () => {
    const p = await preview.locator('.letter-ruler-overlay').boundingBox(), i = await previewImage.boundingBox();
    if (!p || !i) return false;
    return Math.abs((i.x - p.x) / p.width - expected.x) < .005 && Math.abs((i.y - p.y) / p.height - expected.y) < .005 && Math.abs(i.width / p.width - expected.w) < .005 && Math.abs(i.height / p.height - expected.h) < .005;
  }).toBe(true);
  await expect(preview.getByRole('button', { name: 'جابه‌جایی تصویر شناور' })).toHaveCount(0);
  await expect(preview.getByRole('slider', { name: 'تغییر عرض تصویر انتخاب‌شده' })).toHaveCount(0);
  await expect(preview.getByText('این پیش‌نمایش ساده تصویر شناور را در جریان متن نشان می‌دهد', { exact: false })).toHaveCount(0);
});
