// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
const oldFile = { name: 'old.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAADIAQMAAAD82yWhAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEWt2Ob///9KyreRAAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFQYDCY9ATz0AAAAhSURBVGje7cExAQAAAMKg9U9tDQ+gAAAAAAAAAAAAgBcDJ9gAAZxAaBEAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjFUMDY6MDM6MDkrMDA6MDDLoCGeAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTIxVDA2OjAzOjA5KzAwOjAwuv2ZIgAAAABJRU5ErkJggg==', 'base64') };
const newFile = { name: 'new.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAFAAAACgAQMAAAChTXn3AAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEUAAID///9IgCnmAAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFQ0OM/C3ByMAAAAWSURBVDjLY2AYBaNgFIyCUTAKhh8AAAbgAAFOwNLdAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTEyLTIxVDEzOjE0OjUxKzAwOjAwE933QQAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNi0xMi0yMVQxMzoxNDo1MSswMDowMGKAT/0AAAAASUVORK5CYII=', 'base64') };

for (const floating of [false, true]) test(`replace ${floating ? 'floating' : 'flow'} image with undo and save`, async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('تصویر در متن', { exact: true }).click();
  const file = dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]');
  const description = dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری');
  await file.setInputFiles(oldFile); await description.fill('تصویر قبلی');
  await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const old = dialog.locator('img[alt="تصویر قبلی"]'), root = dialog.locator('.demo-resizable-image');
  await expect(old).toBeVisible(); await old.click();
  if (floating) { await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click(); await old.click(); }
  const before = await old.boundingBox();
  const overlayBefore = floating ? await dialog.locator('.letter-ruler-overlay').boundingBox() : null;
  await file.setInputFiles(newFile); await description.fill('تصویر تازه');
  await expect(dialog.getByRole('button', { name: 'درج در متن' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'جایگزینی تصویر انتخاب‌شده' }).click();
  const fresh = dialog.locator('img[alt="تصویر تازه"]');
  await expect(fresh).toBeVisible(); await fresh.evaluate(el => el.decode()); await expect(root).toHaveCount(1);
  if (floating) await expect(root).toHaveClass(/is-floating/);
  const after = await fresh.boundingBox();
  if (!before || !after) throw new Error('Missing image');
  expect(Math.abs(before.width - after.width)).toBeLessThan(2);
  if (floating) { const overlayAfter = await dialog.locator('.letter-ruler-overlay').boundingBox(); if (!overlayBefore || !overlayAfter) throw new Error('Missing page'); expect(Math.abs((before.x - overlayBefore.x) - (after.x - overlayAfter.x))).toBeLessThan(3); expect(Math.abs((before.y - overlayBefore.y) - (after.y - overlayAfter.y))).toBeLessThan(3); }
  await page.keyboard.press('Control+z'); await expect(old).toBeVisible();
  await page.keyboard.press('Control+Shift+z'); await expect(fresh).toBeVisible();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(fresh).toBeVisible(); await fresh.evaluate(el => el.decode()); await expect(root).toHaveCount(1);
  if (floating) await expect(root).toHaveClass(/is-floating/);
});

test('changing the selected image does not replace the wrong image', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.');
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('تصویر در متن', { exact: true }).click();
  const file = dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]');
  const description = dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری');
  await file.setInputFiles(oldFile); await description.fill('اول'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const first = dialog.locator('img[alt="اول"]'); await expect(first).toBeVisible();
  await dialog.locator('.letter-rich-content[contenteditable=true] p').first().click();
  await file.setInputFiles(newFile); await description.fill('دوم'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const second = dialog.locator('img[alt="دوم"]'); await expect(second).toBeVisible();
  await first.click(); await file.setInputFiles(newFile); await description.fill('تازه');
  await second.click();
  const replace = dialog.getByRole('button', { name: 'جایگزینی تصویر انتخاب‌شده' });
  await expect(replace).toBeDisabled(); await expect(first).toBeVisible(); await expect(second).toBeVisible();
  await file.setInputFiles(oldFile); await expect(replace).toBeEnabled(); await replace.click();
  await expect(dialog.locator('img[alt="تازه"]')).toBeVisible(); await expect(first).toBeVisible();
  await expect(dialog.locator('.demo-resizable-image')).toHaveCount(2);
});
