import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { openTool } from './helpers';

/** A 300-page text PDF, written to a temp folder once per worker. */
let bigPdfPath: string | null = null;
async function bigPdf(): Promise<string> {
  if (bigPdfPath) return bigPdfPath;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 300; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Chapter ${Math.ceil(i / 10)} · page ${i}`, { x: 72, y: 720, size: 18, font });
    for (let l = 0; l < 30; l++) p.drawText('The tide comes in twice a day and leaves pools among the rocks.', { x: 72, y: 680 - l * 20, size: 11, font });
    p.drawRectangle({ x: 72, y: 72, width: 200, height: 40, color: rgb((i % 7) / 7, 0.4, 0.6) });
  }
  bigPdfPath = join(mkdtempSync(join(tmpdir(), 'foliokit-big-')), 'three-hundred-pages.pdf');
  writeFileSync(bigPdfPath, await doc.save());
  return bigPdfPath;
}

/**
 * Starts a job that always runs long enough to cancel: 300 pages to PNG at
 * 300 dpi (several seconds at the very least), so the Cancel button can't
 * disappear before the click.
 */
async function startLongJob(page: Page) {
  await openTool(page, '/pdf-to-images');
  await page.locator('input[type=file]').setInputFiles(await bigPdf());
  await expect(page.getByRole('option')).toHaveCount(300, { timeout: 30_000 });
  await page.getByRole('radio', { name: /300/ }).check();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByRole('button', { name: /Cancel/ })).toBeVisible();
}

test('cancel stops a running job and leaves the file open', async ({ page }) => {
  await startLongJob(page);
  const cancel = page.getByRole('button', { name: /Cancel/ });
  await cancel.click();
  await expect(cancel).toBeHidden({ timeout: 3_000 });
  // No result arrives later, and the pages are still there to try again.
  await page.waitForTimeout(3_000);
  await expect(page.getByText('Done · made on this device')).toBeHidden();
  await expect(page.getByRole('option')).toHaveCount(300);
  // The worker restarts cleanly: a short job on the same file finishes.
  await page.getByRole('radio', { name: /72/ }).check();
  await page.getByRole('radio', { name: /Selected/ }).check();
  await page.getByRole('option').first().click();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Done · made on this device')).toBeVisible({ timeout: 90_000 });
});

test('Esc cancels too', async ({ page }) => {
  await startLongJob(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Cancel/ })).toBeHidden({ timeout: 3_000 });
  await page.waitForTimeout(2_000);
  await expect(page.getByText('Done · made on this device')).toBeHidden();
});

test('a 300-page PDF stays responsive while its pages render', async ({ page }) => {
  const path = await bigPdf();

  await openTool(page, '/organize-pdf');
  // Record the longest gap between animation frames while everything loads.
  await page.evaluate(() => {
    const w = window as unknown as { __gaps: number[] };
    w.__gaps = [];
    let last = performance.now();
    const tick = (t: number) => {
      w.__gaps.push(t - last);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const started = Date.now();
  await page.locator('input[type=file]').setInputFiles(path);
  await expect(page.getByRole('option')).toHaveCount(300, { timeout: 30_000 });
  // The first thumbnails show quickly.
  await expect(page.locator('[role=option] img').first()).toBeVisible({ timeout: 5_000 });
  const firstThumb = Date.now() - started;
  // Interaction while thumbnails are still rendering: select, turn, move.
  const first = page.getByRole('option').first();
  await first.click();
  const t0 = Date.now();
  await page.keyboard.press('r');
  await expect(first.locator('.turn').first()).toHaveAttribute('style', /rotate\(90deg\)/, { timeout: 1_000 });
  const turnLatency = Date.now() - t0;
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(3_000);
  const gaps = await page.evaluate(() => (window as unknown as { __gaps: number[] }).__gaps);
  const sorted = [...gaps].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const perf = `first thumbnail ${firstThumb} ms · turn ${turnLatency} ms · frame p95 ${p95.toFixed(1)} ms · max ${sorted.at(-1)!.toFixed(1)} ms`;
  test.info().annotations.push({ type: 'perf', description: perf });
  console.log(perf);
  expect(firstThumb).toBeLessThan(3_000);
  expect(turnLatency).toBeLessThan(500);
  expect(p95).toBeLessThan(50);
});
