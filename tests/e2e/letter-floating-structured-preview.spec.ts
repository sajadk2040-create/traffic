// @ts-nocheck — Executed by Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('structured preview positions floating images using the current nominal page', async ({ page }, testInfo) => {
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
  await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('شناور ساختاریافته');
  await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const editorPage = dialog.locator('.letter-ruler-page').first(), editorImage = editorPage.locator('img[alt="شناور ساختاریافته"]');
  await editorImage.click();
  await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click();
  await dialog.getByRole('button', { name: 'جابه‌جایی تصویر شناور' }).focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowDown');
  await dialog.getByText('اطلاعات نامه، پیوست‌ها و سوابق', { exact: false }).click();
  await dialog.getByText('قالب ساختاریافته فرضی نامه', { exact: true }).click();
  await dialog.getByLabel('نمایش قالب فرضی در پیش‌نمایش').check();
  await dialog.getByText('پیش‌نمایش ساختاریافته تغییرات ثبت‌نشده', { exact: true }).click();
  const preview = dialog.getByRole('region', { name: 'پیش‌نمایش ساختاریافته فرضی نامه' });
  const previewImage = preview.locator('img[alt="شناور ساختاریافته"]');
  const normalized = async (sheet, image) => {
    const a = await sheet.boundingBox(), i = await image.boundingBox();
    if (!a || !i) throw new Error('Missing preview sheet or image');
    return [(i.x - a.x) / a.width, (i.y - a.y) / a.height, i.width / a.width, i.height / a.height];
  };
  const editorValues = () => normalized(editorPage.locator('.letter-ruler-overlay'), editorImage);
  const previewValues = () => normalized(preview.locator('.letter-ruler-overlay'), previewImage);
  const match = async () => expect.poll(async () => {
    const a = await editorValues(), b = await previewValues();
    return a.every((n, index) => Math.abs(n - b[index]) < .005);
  }).toBe(true);
  await expect(preview.locator('.demo-resizable-image.is-floating')).toBeVisible();
  await match();
  await dialog.getByRole('tab', { name: 'چیدمان صفحه' }).click();
  await dialog.getByText('تنظیم صفحه نمونه، سربرگ و پانوشت', { exact: true }).click();
  await dialog.getByLabel('اندازه کاغذ').selectOption('A5');
  await match();
  await dialog.getByLabel('جهت کاغذ').selectOption('landscape');
  await match();
  const expected = await editorValues();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await expect(preview.locator('.demo-resizable-image.is-floating')).toBeVisible();
  await expect.poll(async () => (await previewValues()).every((n, index) => Math.abs(n - expected[index]) < .005)).toBe(true);
  await expect(preview.getByRole('button', { name: 'جابه‌جایی تصویر شناور' })).toHaveCount(0);
  await expect(preview.getByText('بدون تصویر یا امضای واقعی')).toBeVisible();
  await expect(preview.getByText('این پیش‌نمایش ساده تصویر شناور را در جریان متن نشان می‌دهد', { exact: false })).toHaveCount(0);
});
