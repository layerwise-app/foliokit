import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { chromeViewerPageCount, openFiles, openTool, readPdfFile, runAndDownload, sampleFile } from './helpers';

async function drawSignature(page: Page) {
  const canvas = page.getByTestId('signature-canvas');
  // Wait until the pad has sized its canvas to the dialog.
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(100);
  const b = (await canvas.boundingBox())!;
  // hover() waits until the canvas itself receives pointer events (the
  // dialog's modal layer takes a frame to hand them over after opening).
  await canvas.hover({ position: { x: b.width * 0.1, y: b.height * 0.6 } });
  await page.mouse.down();
  for (let t = 0; t <= 1; t += 0.04) {
    await page.mouse.move(b.x + b.width * (0.1 + t * 0.7), b.y + b.height * (0.55 - Math.sin(t * Math.PI * 3) * 0.2), { steps: 3 });
  }
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Use this signature' })).toBeEnabled();
}

test('a drawn signature is placed, stays vector, and is remembered across reloads', async ({ page, browser }) => {
  const out = mkdtempSync(join(tmpdir(), 'foliokit-sign-'));
  await openTool(page, '/sign-pdf');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('foliokit'); q.onsuccess = q.onerror = q.onblocked = r; }));
  await page.reload();
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);

  await page.getByRole('button', { name: 'New signature' }).click();
  await drawSignature(page);
  await expect(page.getByRole('checkbox', { name: /Remember on this device/ })).toBeChecked();
  await page.getByRole('button', { name: 'Use this signature' }).click();
  const placed = page.locator('[data-placement=signature]');
  await expect(placed).toBeVisible();

  // Drag it, then grow it from the corner.
  const box = (await placed.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 60, { steps: 10 });
  await page.mouse.up();
  const moved = (await placed.boundingBox())!;
  expect(moved.x).toBeLessThan(box.x - 60);
  const handle = page.locator('[data-resize-handle]');
  const h = (await handle.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 60, h.y + 20, { steps: 10 });
  await page.mouse.up();
  expect((await placed.boundingBox())!.width).toBeGreaterThan(moved.width + 40);

  await page.getByRole('button', { name: 'Place date' }).click();
  await expect(page.locator('[data-placement=date]')).toBeVisible();

  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.numPages).toBe(6);
  // The signature is drawn as curves: vector paths, no images.
  expect(pdf.imageOps).toBe(0);
  expect(pdf.pathOps).toBeGreaterThan(0);
  expect(await chromeViewerPageCount(browser, path)).toBe(6);

  // Saved on this device: still offered after a reload.
  await page.reload();
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);
  const savedButtons = page.getByRole('button', { name: /Place this signature/ });
  await expect(savedButtons).toHaveCount(1);
  await savedButtons.click();
  await expect(page.locator('[data-placement=signature]')).toBeVisible();

  // Clear saved data asks first, can be undone, and then removes it.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: /Clear saved data/ }).click();
  await expect(page.getByText(/Delete 1 saved signature and your tool settings/)).toBeVisible();
  await page.getByRole('button', { name: 'Keep' }).click();
  await expect(savedButtons).toHaveCount(1);
  await page.getByRole('button', { name: /Clear saved data/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Cleared.')).toBeVisible();
  await expect(savedButtons).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Restored.')).toBeVisible();
  await expect(savedButtons).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: /Clear saved data/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Cleared.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(savedButtons).toHaveCount(0);
  await page.reload();
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);
  await expect(page.getByRole('button', { name: 'New signature' })).toBeVisible();
  await expect(savedButtons).toHaveCount(0);
});

test('only the last three signatures are kept, and each can be deleted', async ({ page }) => {
  await openTool(page, '/sign-pdf');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('foliokit'); q.onsuccess = q.onerror = q.onblocked = r; }));
  await page.reload();
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: 'New signature' }).click();
    await drawSignature(page);
    await page.getByRole('button', { name: 'Use this signature' }).click();
  }
  await expect(page.getByRole('button', { name: /Delete this saved signature/ })).toHaveCount(3);
  await page.getByRole('button', { name: /Delete this saved signature/ }).first().click();
  await expect(page.getByRole('button', { name: /Delete this saved signature/ })).toHaveCount(2);
});

test('a typed signature uses a handwriting font and stays vector', async ({ page }) => {
  const out = mkdtempSync(join(tmpdir(), 'foliokit-sign-'));
  await openTool(page, '/sign-pdf');
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);
  await page.getByRole('button', { name: 'New signature' }).click();
  await page.getByRole('radio', { name: 'Type' }).click();
  await page.getByLabel('Your name').fill('Robin Okafor');
  await page.getByRole('button', { name: 'Use this signature' }).click();
  await expect(page.locator('[data-placement=signature]')).toBeVisible();
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.imageOps).toBe(0);
  expect(pdf.pathOps).toBeGreaterThan(0);
  // Glyph outlines, not text: the name appears once, from the lease itself.
  expect(pdf.pages[0].text.split('Robin Okafor').length - 1).toBe(1);
});
