// @ts-nocheck — Run with Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';
const oldFile = { name: 'old.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAZAAAADIAQMAAAD82yWhAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAABlBMVEWt2Ob///9KyreRAAAAAWJLR0QB/wIt3gAAAAd0SU1FB+oMFQYDCY9ATz0AAAAhSURBVGje7cExAQAAAMKg9U9tDQ+gAAAAAAAAAAAAgBcDJ9gAAZxAaBEAAAAldEVYdGRhdGU6Y3JlYXRlADIwMjYtMTItMjFUMDY6MDM6MDkrMDA6MDDLoCGeAAAAJXRFWHRkYXRlOm1vZGlmeQAyMDI2LTEyLTIxVDA2OjAzOjA5KzAwOjAwuv2ZIgAAAABJRU5ErkJggg==', 'base64') };

test('flow image alignment preserves physical anchors, history and saved preview', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop pointer and keyboard coverage.'); test.setTimeout(100_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click();
  await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await dialog.getByRole('tab', { name: 'درج' }).click();
  await dialog.getByText('تصویر در متن', { exact: true }).click();
  await dialog.locator('input[type=file][accept="image/png,image/jpeg,image/webp"]').setInputFiles(oldFile);
  await dialog.getByLabel('توضیح تصویر برای دسترس‌پذیری').fill('تراز آزمون'); await dialog.getByRole('button', { name: 'درج در متن' }).click();
  const img = dialog.locator('img[alt="تراز آزمون"]'); await expect(img).toBeVisible(); await img.click();
  await dialog.getByLabel('عرض دقیق تصویر در جریان متن').fill('۱۶۰'); await dialog.getByRole('button', { name: 'ثبت عرض دقیق تصویر' }).click();
  const root = dialog.locator('.demo-resizable-image'), left = dialog.getByRole('button', { name: 'تراز تصویر چپ' }), center = dialog.getByRole('button', { name: 'تراز تصویر وسط' });
  const coords = () => root.evaluate(el => { const container = el.getBoundingClientRect(), picture = el.querySelector('img').getBoundingClientRect(); return { left: picture.left - container.left, right: container.right - picture.right, width: picture.width }; });
  expect((await coords()).right).toBeLessThan(2); await center.click(); let box = await coords(); expect(Math.abs(box.left - box.right)).toBeLessThan(2);
  await left.click(); expect((await coords()).left).toBeLessThan(2);
  await page.keyboard.press('Control+z'); box = await coords(); expect(Math.abs(box.left - box.right)).toBeLessThan(2);
  await page.keyboard.press('Control+Shift+z'); expect((await coords()).left).toBeLessThan(2);
  const handle = dialog.getByRole('slider', { name: 'تغییر عرض تصویر انتخاب‌شده' }); await handle.scrollIntoViewIfNeeded(); let grip = await handle.boundingBox();
  await page.mouse.move(grip.x + 8, grip.y + 8); await page.mouse.down(); await page.mouse.move(grip.x + 38, grip.y + 8, { steps: 5 }); await page.mouse.up();
  box = await coords(); expect(box.left).toBeLessThan(2); expect(box.width).toBeGreaterThan(188);
  await center.click(); await handle.scrollIntoViewIfNeeded(); grip = await handle.boundingBox(); const previous = (await coords()).width;
  await page.mouse.move(grip.x + 8, grip.y + 8); await page.mouse.down(); await page.mouse.move(grip.x - 12, grip.y + 8, { steps: 5 }); await page.mouse.up();
  box = await coords(); expect(Math.abs(box.left - box.right)).toBeLessThan(2); expect(Math.abs(box.width - previous - 40)).toBeLessThan(2);
  await dialog.getByRole('button', { name: 'شناور کردن تصویر' }).click(); await expect(left).toBeDisabled();
  await dialog.getByRole('button', { name: 'بازگشت تصویر به جریان متن' }).click(); await expect(center).toHaveAttribute('aria-pressed', 'true');
  await left.click(); await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  const preview = dialog.locator('.letter-rich-content:not([contenteditable=true]) .demo-resizable-image'); await expect(preview).toHaveAttribute('data-demo-image-align', 'left');
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); await expect(root).toHaveAttribute('data-demo-image-align', 'left');
});
