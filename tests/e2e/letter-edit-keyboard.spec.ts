// @ts-nocheck — Playwright CLI when @playwright/test is installed.
import { test, expect } from '@playwright/test';

test('letter typing keys do not trigger canvas shortcuts and view defaults stay local', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(120_000);
  await page.goto('/'); const play = page.locator('button[title="توقف (Space)"], button[title="شروع شبیه‌سازی (Space)"]'); await expect(play).toHaveCount(1);
  const initialPlayTitle = await play.getAttribute('title'); await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await page.keyboard.press('Space'); await expect(play).not.toHaveAttribute('title', initialPlayTitle); await page.keyboard.press('Space'); await expect(play).toHaveAttribute('title', initialPlayTitle);
  await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible();
  const sheet = dialog.getByRole('region', { name: 'برگه ویرایش نامه' });
  await expect(dialog.locator('.letter-ruler-horizontal')).toBeHidden(); await expect(dialog.getByRole('slider', { name: /حاشیه/ })).toHaveCount(0);
  await expect(dialog.getByText(/خط‌کش بر حسب سانتی‌متر است/)).toHaveCount(0);
  await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.type('abc def'); await expect(editor).toContainText('abc def');
  await page.keyboard.press('Backspace'); await expect(editor).toContainText('abc de'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Delete'); await expect(editor).toContainText('abc d');
  await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('next line'); await expect(editor.locator('p')).toHaveCount(2); await expect(editor).toContainText('next line');
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('next line');
  const copy = sheet.getByLabel('متن رونوشت روی برگه'); await copy.fill(''); await expect(sheet.locator('div[aria-hidden="true"]').filter({ hasText: /^رونوشت:$/ })).toHaveCount(0);
  await copy.fill('رونوشت آزمایشی'); await expect(sheet.locator('div[aria-hidden="true"]').filter({ hasText: /^رونوشت:$/ })).toHaveCount(1);
  const sender = sheet.getByLabel('نام و سمت فرستنده روی برگه'); await sender.fill(''); await expect(sender).toHaveAttribute('placeholder', 'برای درج فرستنده اینجا کلیک و تایپ کنید');
  const viewTab = dialog.getByRole('tab', { name: 'نمایش', exact: true }); await viewTab.focus(); await page.keyboard.press('Space'); await expect(viewTab).toHaveAttribute('aria-selected', 'true');
  const rulerToggle = dialog.getByLabel('خط‌کش‌ها'); await rulerToggle.focus(); await page.keyboard.press('Space'); await expect(rulerToggle).toBeChecked(); await expect(play).toHaveAttribute('title', initialPlayTitle); await dialog.getByLabel('خطوط حاشیه').check(); await expect(dialog.locator('.letter-ruler-horizontal')).toBeVisible(); await expect(dialog.getByRole('slider', { name: /حاشیه/ })).toHaveCount(4); const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('letter-editor-view-preferences-v1') || '{}')); expect(saved.rulers).toBe(true); expect(saved.margins).toBe(true);
});

test('recipient prompt starts an in-place search without deleting existing body', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); const original = await editor.innerText();
  await dialog.getByText(/اطلاعات نامه، پیوست‌ها و سوابق/).click(); const remove = dialog.getByRole('button', { name: /^حذف گیرنده / }); while (await remove.count()) await remove.first().click();
  const prompt = dialog.getByRole('button', { name: 'برای اضافه کردن گیرندگان اینجا تایپ کنید' }); await expect(prompt).toBeVisible();
  await prompt.click(); await expect(prompt).toHaveCount(0); await page.keyboard.insertText('دبیرخانه'); const suggestions = dialog.getByRole('listbox', { name: 'پیشنهاد گیرنده فرضی' }); await expect(suggestions).toBeVisible();
  await page.keyboard.press('Enter'); await expect(suggestions).toHaveCount(0); await expect(editor).toContainText('دبیرخانه فرضی'); await expect(editor).toContainText(original.trim());
  await expect(dialog.getByRole('button', { name: 'حذف گیرنده دبیرخانه فرضی' })).toHaveCount(1);
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('دبیرخانه فرضی'); await expect(editor).toContainText(original.trim());
});


test('recipient prompt is visible with existing recipients and can add another', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); const original = await editor.innerText();
  const prompt = dialog.getByRole('button', { name: 'برای اضافه کردن گیرندگان اینجا تایپ کنید' }); await expect(prompt).toBeVisible();
  await prompt.click(); await page.keyboard.insertText('دبیرخانه'); await expect(dialog.getByRole('listbox', { name: 'پیشنهاد گیرنده فرضی' })).toBeVisible(); await page.keyboard.press('Enter');
  await expect(editor).toContainText('دبیرخانه فرضی'); await expect(editor).toContainText(original.trim()); await expect(prompt).toBeVisible();
  await dialog.getByText(/اطلاعات نامه، پیوست‌ها و سوابق/).click(); await expect(dialog.getByRole('button', { name: 'حذف گیرنده دبیرخانه فرضی' })).toHaveCount(1);
});

test('recipient selection advances to the next line for another recipient', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); const original = await editor.innerText();
  await dialog.getByRole('button', { name: 'برای اضافه کردن گیرندگان اینجا تایپ کنید' }).click();
  const list = dialog.getByRole('listbox', { name: 'پیشنهاد گیرنده فرضی' }); await page.keyboard.insertText('دبیرخانه'); await expect(list).toBeVisible(); await page.keyboard.press('Enter');
  await expect(editor).toContainText('دبیرخانه فرضی'); await page.keyboard.insertText('مسئول مالی'); await expect(list).toBeVisible(); await page.keyboard.press('Enter');
  await expect(editor).toContainText('مسئول مالی فرضی'); await expect(editor).toContainText(original.trim());
  const paragraphs = await editor.locator('p').allTextContents(); const first = paragraphs.findIndex(p => p.includes('دبیرخانه فرضی')), second = paragraphs.findIndex(p => p.includes('مسئول مالی فرضی'));
  expect(first).toBeGreaterThanOrEqual(0); expect(second).toBeGreaterThan(first);
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('مسئول مالی فرضی'); await expect(editor).toContainText('دبیرخانه فرضی');
  await page.keyboard.press('Control+Shift+z'); await expect(editor).toContainText('مسئول مالی فرضی');
  await dialog.getByText(/اطلاعات نامه، پیوست‌ها و سوابق/).click(); await expect(dialog.getByRole('button', { name: 'حذف گیرنده دبیرخانه فرضی' })).toHaveCount(1); await expect(dialog.getByRole('button', { name: 'حذف گیرنده مسئول مالی فرضی' })).toHaveCount(1);
});

test('reopening the recipient prompt preserves recipient order and existing text', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]'); await expect(editor).toBeVisible(); const original = await editor.innerText();
  const prompt = dialog.getByRole('button', { name: 'برای اضافه کردن گیرندگان اینجا تایپ کنید' }), suggestions = dialog.getByRole('listbox', { name: 'پیشنهاد گیرنده فرضی' });
  await prompt.click(); await page.keyboard.insertText('دبیرخانه'); await expect(suggestions).toBeVisible(); await page.keyboard.press('Enter'); await expect(prompt).toBeVisible();
  await prompt.click(); await page.keyboard.insertText('مسئول مالی'); await expect(suggestions).toBeVisible(); await page.keyboard.press('Enter');
  const paragraphs = await editor.locator('p').allTextContents(); const first = paragraphs.findIndex(p => p.includes('دبیرخانه فرضی')), second = paragraphs.findIndex(p => p.includes('مسئول مالی فرضی'));
  expect(first).toBeGreaterThanOrEqual(0); expect(second).toBeGreaterThan(first); await expect(editor).toContainText(original.trim());
  await page.keyboard.press('Control+z'); await expect(editor).not.toContainText('مسئول مالی فرضی'); await expect(editor).toContainText('دبیرخانه فرضی');
  await page.keyboard.press('Control+Shift+z'); await expect(editor).toContainText('مسئول مالی فرضی');
});

test('inline recipient keyboard selection exposes its active option', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-rtl', 'Desktop keyboard coverage.'); test.setTimeout(120_000);
  await page.goto('/'); await page.getByRole('button', { name: 'فرایندهای نمونه', exact: true }).click(); await page.getByText('نمونه کارتابل مشترک نامه و فرایند').click();
  await page.locator('tbody tr').filter({ hasText: 'پیش‌نویس فرضی درخواست' }).first().dblclick(); const dialog = page.getByRole('dialog', { name: 'پیش‌نویس فرضی درخواست' });
  await dialog.getByRole('button', { name: 'ویرایش پیش‌نویس فرضی' }).click(); const editor = dialog.locator('.letter-rich-content[contenteditable=true]');
  await dialog.getByText(/اطلاعات نامه، پیوست‌ها و سوابق/).click(); const remove = dialog.getByRole('button', { name: /^حذف گیرنده / }); while (await remove.count()) await remove.first().click();
  await dialog.getByRole('button', { name: 'برای اضافه کردن گیرندگان اینجا تایپ کنید' }).click(); await page.keyboard.insertText('کارمند نمونه');
  const list = dialog.getByRole('listbox', { name: 'پیشنهاد گیرنده فرضی' }); await expect(list.getByRole('option')).toHaveCount(2);
  await expect(editor).toHaveAttribute('aria-autocomplete', 'list'); const listId = await list.getAttribute('id'); await expect(editor).toHaveAttribute('aria-controls', listId);
  const firstId = await editor.getAttribute('aria-activedescendant'); await expect(page.locator(`[id="${firstId}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown'); await expect(editor).toHaveAttribute('aria-activedescendant', /person-b$/); const activeId = await editor.getAttribute('aria-activedescendant'); await expect(page.locator(`[id="${activeId}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter'); await expect(editor).toContainText('کارمند نمونه ب'); await expect(editor).not.toHaveAttribute('aria-activedescendant'); await expect(editor).not.toHaveAttribute('aria-controls');
});
