// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
const oldFile = { name: 'old.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAADIAQMAAAD82yWhAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEWt2Ob///9KyreRAAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFQYDCY9ATz0AAAAhSURBVGje7cExAQAAAMKg9U9tDQ+gAAAAAAAAAAAAgBcDJ9gAAZxAaBEAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjFUMDY6MDM6MDkrMDA6MDDLoCGeAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTIxVDA2OjAzOjA5KzAwOjAwuv2ZIgAAAABJRU5ErkJggg==', 'base64') };
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

test('crop selection, history, restoration and Word export keep only cropped pixels', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop pointer and keyboard coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click(); await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('تصویر در متن', { exact: true }).click();
  await dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles(oldFile);
  await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('برش آزمایشی'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const image = dialog.locator('img[alt="برش آزمایشی"]'); await expect(image).toBeVisible(); await image.click();
  const original = await image.getAttribute('src'); await dialog.getByText('برش و چرخش تصویر انتخاب‌شده', { exact: true }).click();
  const preview = dialog.getByLabel('پیش‌نمایش محدوده برش'); const bounds = await preview.boundingBox(); if (!bounds) throw new Error('Missing crop preview');
  await page.mouse.move(bounds.x + 0.1, bounds.y + 0.1); await page.mouse.down(); await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 0.1, { steps: 5 }); await page.mouse.up();
  await expect(dialog.getByLabel('حذف از راست')).toHaveValue('50');
  const apply = dialog.getByRole('button', { name: 'ثبت برش تصویر' }); await expect(apply).toBeEnabled(); await apply.click();
  await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([200, 200]);
  const cropped = await image.getAttribute('src'); expect(cropped).not.toBe(original);
  await page.keyboard.press('Control+z'); await expect(image).toHaveAttribute('src', original);
  await page.keyboard.press('Control+Shift+z'); await expect(image).toHaveAttribute('src', cropped);
  await dialog.getByRole('button', { name: 'بازیابی تصویر پیش از برش یا چرخش' }).click(); await expect(image).toHaveAttribute('src', original);
  await page.keyboard.press('Control+z'); await expect(image).toHaveAttribute('src', cropped);
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(image).toHaveAttribute('src', cropped); await image.click();
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click();
  await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'دریافت Word آزمایشی' }).click()]);
  const zip = unzipSync(new Uint8Array(await readFile(await download.path()))), media = Object.keys(zip).filter(name => name.startsWith('word/media/') && !name.endsWith('/'));
  expect(media).toHaveLength(1); expect(Buffer.from(zip[media[0]])).toEqual(Buffer.from(cropped.split(',')[1], 'base64'));
});


test('oversized and stale asynchronous crops do not change the selected image', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click(); await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('تصویر در متن', { exact: true }).click();
  await dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles(oldFile); await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('مقصد برش'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const image = dialog.locator('img[alt="مقصد برش"]'); await image.click(); const original = await image.getAttribute('src');
  await dialog.getByText('برش و چرخش تصویر انتخاب‌شده', { exact: true }).click(); await dialog.getByLabel('حذف از راست').fill('50');
  await page.evaluate(() => { window.__realToBlob = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (cb, type) { setTimeout(() => cb(new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type })), 10); }; });
  await dialog.getByRole('button', { name: 'ثبت برش تصویر' }).click(); await expect(dialog.getByText(/از سقف ۲ مگابایت بیشتر است/)).toBeVisible(); await expect(image).toHaveAttribute('src', original);
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = function (cb, ...args) { return window.__realToBlob.call(this, blob => setTimeout(() => cb(blob), 1500), ...args); }; });
  await dialog.getByRole('button', { name: 'ثبت برش تصویر' }).click(); await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click();
  await expect(dialog.getByText(/انتخاب تصویر تغییر کرده است|تصویر انتخاب‌شده تغییر کرده است/)).toBeVisible(); await expect(image).toHaveAttribute('src', original);
  await expect(dialog.getByRole('button', { name: 'ثبت برش تصویر' })).toBeDisabled();
});

const rotationFile = { name: 'rotation.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAADIAgMAAAC7e19xAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAACVBMVEX/AAAAAP////8Ul8VoAAAAAWJLR0QCZgt8ZAAAAAd0SU1FB+oMFRUSKI6QYVoAAABjSURBVHja7c0xDQAADAOgmpx/K9PQswkYIKldrT8kEolEIpFIJBKJRCKRSCQSiUQikUgkEolEIpFIJBKJRCKRSCQSiUQikUgkEolEIpFIJBKJRCKRSCQSiUQikUgkEolEMpo8rar5Bc/p7TQAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjFUMjE6MTg6NDArMDA6MDB/AYx1AAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTIxVDIxOjE4OjQwKzAwOjAwDlw0yQAAAABJRU5ErkJggg==', 'base64') };

test('quarter-turn rotations preserve pixels, history, original and Word export', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click(); await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click(); await dialog.getByText('تصویر در متن', { exact: true }).click();
  await dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles(rotationFile); await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('چرخش آزمایشی'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const image = dialog.locator('img[alt="چرخش آزمایشی"]'); await expect(image).toBeVisible(); await image.click(); const original = await image.getAttribute('src');
  await dialog.getByText('برش و چرخش تصویر انتخاب‌شده', { exact: true }).click();
  const right = dialog.getByRole('button', { name: 'چرخش تصویر ۹۰ درجه به راست' }), left = dialog.getByRole('button', { name: 'چرخش تصویر ۹۰ درجه به چپ' });
  const pixels = () => image.evaluate(el => { const canvas = document.createElement('canvas'); canvas.width = el.naturalWidth; canvas.height = el.naturalHeight; const ctx = canvas.getContext('2d'); ctx.drawImage(el, 0, 0); return [Array.from(ctx.getImageData(10, 10, 1, 1).data), Array.from(ctx.getImageData(10, canvas.height - 10, 1, 1).data)]; });
  await right.click(); await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([200, 400]);
  const rotated = await image.getAttribute('src'); expect(await pixels()).toEqual([[255, 0, 0, 255], [0, 0, 255, 255]]);
  await page.keyboard.press('Control+z'); await expect(image).toHaveAttribute('src', original); await page.keyboard.press('Control+Shift+z'); await expect(image).toHaveAttribute('src', rotated);
  await dialog.getByRole('button', { name: 'بازیابی تصویر پیش از برش یا چرخش' }).click(); await expect(image).toHaveAttribute('src', original);
  await left.click(); await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([200, 400]); expect(await pixels()).toEqual([[0, 0, 255, 255], [255, 0, 0, 255]]);
  const saved = await image.getAttribute('src'); await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(image).toHaveAttribute('src', saved);
  await dialog.getByRole('tab', { name: 'ابزارها و فایل' }).click(); await dialog.getByText('خروجی Word آزمایشی', { exact: true }).click(); await dialog.getByRole('button', { name: 'آماده‌سازی و بررسی محدودیت‌ها' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'دریافت Word آزمایشی' }).click()]);
  const zip = unzipSync(new Uint8Array(await readFile(await download.path()))), media = Object.keys(zip).filter(name => name.startsWith('word/media/') && !name.endsWith('/'));
  expect(media).toHaveLength(1); expect(Buffer.from(zip[media[0]])).toEqual(Buffer.from(saved.split(',')[1], 'base64'));
});
