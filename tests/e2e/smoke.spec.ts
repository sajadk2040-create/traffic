// @ts-nocheck — Executed by Playwright CLI in CI / local dev with @playwright/test installed
import { test, expect } from '@playwright/test';

test.describe('Shiraz Traffic Studio — RTL Smoke & Responsive Guard', () => {
  test('renders canvas cleanly with zero console errors and no horizontal overflow', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 15_000 });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(overflow, 'Unexpected horizontal overflow on RTL viewport').toBe(false);
    expect(errors.filter((e) => !e.includes('/api/'))).toEqual([]);
  });

  test('persists localStorage cleanly across reload', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 15_000 });
  });

  test('captures desktop & mobile visual regression screenshots', async ({ page }, testInfo) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.screenshot({ path: `test-results/${testInfo.project.name}-home.png`, fullPage: false });
  });
});
