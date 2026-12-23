// @ts-nocheck — Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

async function openDraft(page) {
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); return { dialog, editor };
}
async function addInline(page, dialog, editor) {
  await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' شماره 123');
  const choices = dialog.getByRole('listbox', { name: 'پیشنهاد نامه فرضی' }); await expect(choices).toBeVisible(); await choices.getByRole('option', { name: /درخواست بررسی خرید خدمات/ }).click(); await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
}

test('inline references and attachments appear together without automatic attachment', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor);
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' }); await expect(related).toContainText('درخواست بررسی خرید خدمات'); await expect(related).toContainText('در متن: ۱ مورد'); await expect(related).toContainText('پیوست نشده');
  const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' }); await expect(sheet.getByRole('button', { name: 'ندارد', exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click();
  const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' }), compact = panel.getByRole('region', { name: 'نامه‌های مرتبط برای پیوست' }); await expect(compact).toContainText('پیوست نشده');
  await compact.getByRole('button', { name: 'افزودن به پیوست' }).click(); await expect(compact).toContainText('پیوست شده'); await expect(related).toContainText('پیوست شده'); await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toContainText('درخواست بررسی خرید خدمات'); await expect(panel.getByLabel('ظرفیت پیوست‌ها')).toContainText('تعداد: ۱ از ۱۰ پیوست · حجم: ۰ از ۴۰٬۹۶۰');
  await panel.getByRole('button', { name: 'حذف درخواست بررسی خرید خدمات' }).click(); await expect(related).toContainText('پیوست نشده'); await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
  await compact.getByRole('button', { name: 'افزودن به پیوست' }).click(); await expect(related).toContainText('پیوست شده'); await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click();
  page.once('dialog', d => d.accept()); await dialog.getByRole('button', { name: 'حذف اتصال، بدون حذف متن' }).click(); await expect(editor.locator('[data-demo-inline-reference]')).toHaveCount(0); await expect(editor).toContainText('۱۲۳۴۵۶'); await expect(related).toContainText('پیوست شده'); await expect(related).not.toContainText('در متن:');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible(); await expect(related).toContainText('پیوست شده');
});

test('changed inline links stay visible but cannot become attachments', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor); const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' });
  await editor.locator('[data-demo-inline-reference]').evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); }); await page.keyboard.insertText('9999');
  await expect(related).toContainText('اتصال متن تغییر کرده یا قابل بررسی نیست'); await expect(related.getByRole('button', { name: 'افزودن به پیوست' })).toBeDisabled();
});

test('a letter attached first appears as related and stays distinct from an inline link', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const { dialog, editor } = await openDraft(page); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click();
  const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' }); await panel.getByRole('button', { name: 'جست‌وجوی نامه' }).click(); await panel.getByLabel('شناسه، شماره ثبت یا موضوع نامه فرضی').fill('123456');
  await panel.getByRole('button', { name: 'افزودن درخواست بررسی خرید خدمات به پیوست' }).click(); const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' });
  const compact = panel.getByRole('region', { name: 'نامه‌های مرتبط برای پیوست' });
  await expect(compact).toContainText('درخواست بررسی خرید خدمات'); await expect(compact).toContainText('پیوست شده'); await expect(compact).not.toContainText('در متن:');
  await expect(related).toContainText('پیوست شده'); await expect(related).not.toContainText('در متن:'); await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click();
  await addInline(page, dialog, editor); await expect(related).toContainText('در متن: ۱ مورد'); await expect(related.locator('li')).toHaveCount(1); await expect(related.getByRole('button', { name: 'پیوست شده ✓' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); page.once('dialog', d => d.accept()); await panel.getByRole('button', { name: 'تغییر وضعیت به ندارد' }).click();
  await expect(related).toContainText('پیوست نشده'); await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
  await related.getByRole('button', { name: 'افزودن به پیوست' }).click(); await expect(sheet.getByRole('button', { name: 'دارد', exact: true })).toBeVisible(); await expect(related).toContainText('پیوست شده');
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible(); await expect(related).toContainText('در متن: ۱ مورد'); await expect(related).toContainText('پیوست شده');
});

test('repeated mentions share one related row and follow editor undo', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(120_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor);
  await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' شماره 123');
  const choices = dialog.getByRole('listbox', { name: 'پیشنهاد نامه فرضی' }); await expect(choices).toBeVisible(); await choices.getByRole('option', { name: /درخواست بررسی خرید خدمات/ }).click();
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' }); await expect(related.locator('li')).toHaveCount(1); await expect(related).toContainText('در متن: ۲ مورد');
  await page.keyboard.press('Control+z'); await expect(related).toContainText('در متن: ۱ مورد'); await page.keyboard.press('Control+Shift+z'); await expect(related).toContainText('در متن: ۲ مورد');
});

test('related list can remove an attachment without removing its text link', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor);
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' }); await related.getByRole('button', { name: 'افزودن به پیوست' }).click();
  const remove = related.getByRole('button', { name: 'حذف پیوست درخواست بررسی خرید خدمات' }); await expect(remove).toBeVisible();
  page.once('dialog', d => d.dismiss()); await remove.click(); await expect(related).toContainText('پیوست شده');
  page.once('dialog', d => d.accept()); await remove.click(); await expect(related).toContainText('پیوست نشده'); await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
  await expect(dialog.getByText(/اگر پیوست دیگری ندارید، وضعیت پیوست را به «ندارد» تغییر دهید/)).toBeVisible();
  const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' }); await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  await panel.getByRole('button', { name: 'جست‌وجوی نامه' }).click(); await panel.getByLabel('شناسه، شماره ثبت یا موضوع نامه فرضی').fill('123456'); await panel.getByRole('button', { name: 'افزودن درخواست بررسی خرید خدمات به پیوست' }).click();
  await expect(related).toContainText('پیوست شده'); await expect(dialog.getByText(/اگر پیوست دیگری ندارید/)).toHaveCount(0); await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).click();
  page.once('dialog', d => d.accept()); await remove.click(); await expect(related).toContainText('پیوست نشده');
  await related.getByRole('button', { name: 'افزودن به پیوست' }).click(); await expect(dialog.getByText(/اگر پیوست دیگری ندارید/)).toHaveCount(0);
  page.once('dialog', d => d.accept()); await dialog.getByRole('button', { name: 'حذف اتصال، بدون حذف متن' }).click(); await expect(editor).toContainText('۱۲۳۴۵۶');
  page.once('dialog', d => d.accept()); await remove.click(); await expect(related).toHaveCount(0); await expect(editor).toContainText('۱۲۳۴۵۶'); await expect(dialog.getByText(/اگر پیوست دیگری ندارید/)).toBeVisible();
  await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); await sheet.getByRole('button', { name: 'تغییر وضعیت به ندارد' }).click(); await expect(dialog.getByText(/اگر پیوست دیگری ندارید/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click(); await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
});

test('related letters and attachment actions work in touch-emulated layout', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-rtl', 'Touch-emulated mobile coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'بستن پنل لایه‌ها' }).tap(); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).tap(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').tap();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).tap(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await editor.tap(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' شماره 123');
  const suggestions = dialog.getByRole('listbox', { name: 'پیشنهاد نامه فرضی' }); await expect(suggestions).toBeVisible(); await suggestions.getByRole('option', { name: /درخواست بررسی خرید خدمات/ }).tap();
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' }); await expect(related).toContainText('پیوست نشده');
  const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' }); await sheet.getByRole('button', { name: 'ندارد', exact: true }).tap(); await sheet.getByRole('button', { name: 'دارد', exact: true }).tap();
  const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' }), compact = panel.getByRole('region', { name: 'نامه‌های مرتبط برای پیوست' }); await expect(compact).toContainText('پیوست نشده');
  await compact.getByRole('button', { name: 'افزودن به پیوست' }).tap(); await expect(compact).toContainText('پیوست شده'); await expect(related).toContainText('پیوست شده');
  await panel.getByRole('button', { name: 'بستن ویرایش پیوست‌ها' }).tap(); page.once('dialog', d => d.accept()); await related.getByRole('button', { name: 'حذف پیوست درخواست بررسی خرید خدمات' }).tap();
  await expect(related).toContainText('پیوست نشده'); await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
});

test('saved attachment removal survives reopening while unsaved changes are discarded', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(180_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor);
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' });
  await related.getByRole('button', { name: 'افزودن به پیوست' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  const reopen = async () => {
    await dialog.getByRole('button', { name: 'بستن جزئیات' }).click();
    await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
    await expect(dialog).toBeVisible();
  };
  await reopen(); await expect(related).toContainText('در متن: ۱ مورد'); await expect(related).toContainText('پیوست شده');
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  page.once('dialog', d => d.accept()); await related.getByRole('button', { name: 'حذف پیوست درخواست بررسی خرید خدمات' }).click();
  await expect(related).toContainText('پیوست نشده');
  await dialog.getByRole('button', { name: 'انصراف', exact: true }).click();
  await expect(related).toContainText('پیوست شده'); await expect(related).toContainText('در متن: ۱ مورد');
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  page.once('dialog', d => d.accept()); await related.getByRole('button', { name: 'حذف پیوست درخواست بررسی خرید خدمات' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await expect(dialog.getByRole('alert')).toContainText('برای وضعیت «دارد»');
  const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'دارد', exact: true }).click(); await sheet.getByRole('button', { name: 'تغییر وضعیت به ندارد' }).click();
  await dialog.getByRole('button', { name: 'ثبت تغییر محلی' }).click();
  await expect(dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' })).toBeVisible();
  await reopen(); await expect(related).toContainText('در متن: ۱ مورد'); await expect(related).toContainText('پیوست نشده');
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
});

test('closing an edited letter confirms and discards unsaved text links and attachments', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(150_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor);
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' });
  await related.getByRole('button', { name: 'افزودن به پیوست' }).click();
  page.once('dialog', d => d.dismiss()); await dialog.getByRole('button', { name: 'بستن جزئیات' }).click();
  await expect(dialog).toBeVisible(); await expect(related).toContainText('در متن: ۱ مورد'); await expect(related).toContainText('پیوست شده');
  await expect(editor.locator('[data-demo-inline-reference]')).toHaveText('۱۲۳۴۵۶');
  page.once('dialog', d => d.accept()); await dialog.getByRole('button', { name: 'بستن جزئیات' }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick();
  await expect(dialog).toBeVisible(); await expect(related).toHaveCount(0);
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click();
  await expect(editor.locator('[data-demo-inline-reference]')).toHaveCount(0);
  await expect(dialog.getByRole('region', { name: 'برگه ویرایش نامه' }).getByRole('button', { name: 'ندارد', exact: true })).toBeVisible();
});

test('local attachment feedback explains rejected files and updates after removal', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const fs = await import('node:fs/promises');
  const pdf = testInfo.outputPath('document.pdf'), empty = testInfo.outputPath('empty.pdf'), invalid = testInfo.outputPath('unsupported.txt');
  await fs.writeFile(pdf, 'sample'); await fs.writeFile(empty, ''); await fs.writeFile(invalid, 'sample');
  const { dialog } = await openDraft(page); const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await sheet.getByRole('button', { name: 'ندارد', exact: true }).click(); await sheet.getByRole('button', { name: 'دارد', exact: true }).click();
  const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' }); const input = panel.locator('input[type=file]');
  await input.setInputFiles([pdf, empty, invalid]);
  await expect(panel.getByRole('status')).toContainText('۱ فایل اضافه شد');
  await expect(panel.getByRole('status')).toContainText('نام یا نوع نامجاز: ۱');
  await expect(panel.getByRole('status')).toContainText('فایل خالی یا بیش از ۱۰ مگابایت: ۱');
  await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toContainText('document.pdf');
  await expect(panel.getByLabel('ظرفیت پیوست‌ها')).toContainText('تعداد: ۱ از ۱۰ پیوست · حجم: ۱ از ۴۰٬۹۶۰');
  await input.setInputFiles(pdf); await expect(panel.getByRole('status')).toContainText('فایل تکراری: ۱');
  await panel.getByRole('button', { name: 'حذف document.pdf' }).click();
  await expect(panel.getByRole('status')).toContainText('از پیوست‌ها حذف شد');
  await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toHaveCount(0);
  await expect(panel.getByLabel('ظرفیت پیوست‌ها')).toContainText('تعداد: ۰ از ۱۰ پیوست · حجم: ۰ از ۴۰٬۹۶۰');
});

test('attachment feedback follows changes made from either related list or panel', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  const { dialog, editor } = await openDraft(page); await addInline(page, dialog, editor);
  const related = dialog.getByRole('region', { name: 'نامه‌های مرتبط کارتابل' });
  await related.getByRole('button', { name: 'افزودن به پیوست' }).click();
  await expect(dialog.getByText('نامه به پیوست اضافه شد؛ برای نگهداری تغییرات نامه را ثبت کنید.')).toBeVisible();
  const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' }); await sheet.getByRole('button', { name: 'دارد', exact: true }).click();
  const panel = sheet.getByRole('region', { name: 'ویرایش پیوست‌های نامه' });
  await panel.getByRole('button', { name: 'حذف درخواست بررسی خرید خدمات' }).click();
  await expect(panel.getByRole('status')).toContainText('از پیوست‌ها حذف شد');
  await expect(dialog.getByText('نامه به پیوست اضافه شد؛ برای نگهداری تغییرات نامه را ثبت کنید.')).toHaveCount(0);
  await related.getByRole('button', { name: 'افزودن به پیوست' }).click();
  await expect(related).toContainText('پیوست شده');
  await sheet.getByRole('button', { name: 'دارد', exact: true }).click();
  await expect(panel.getByText(/از پیوست‌ها حذف شد/)).toHaveCount(0);
  await expect(panel.getByLabel('پیوست‌های انتخاب‌شده')).toContainText('درخواست بررسی خرید خدمات');
});
