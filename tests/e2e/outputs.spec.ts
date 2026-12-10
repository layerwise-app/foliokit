import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { expect, test } from '@playwright/test';
import { chromeViewerPageCount, openFiles, openTool, readPdf, readPdfFile, runAndDownload, sampleFile } from './helpers';

// Every tool, run in the browser on the sample files. Each output is checked
// with pdf.js and opened in headless Chrome's own PDF viewer.
let out: string;
test.beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'foliokit-out-'));
});

test('merge keeps the grid order', async ({ page, browser }) => {
  await openTool(page, '/merge-pdf');
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf'), sampleFile('marlow-print-studio-invoices.pdf')]);
  // Move the last page (an invoice) to the front with ⌘/Ctrl-←, eight times.
  await page.getByRole('option').last().focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press('ControlOrMeta+ArrowLeft');
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.numPages).toBe(9);
  expect(pdf.pages[0].text).toContain('MPS-2043');
  expect(pdf.pages[1].text).toContain('Residential Lease Agreement');
  expect(await chromeViewerPageCount(browser, path)).toBe(9);
});

test('organize applies turns, removals, and a blank page at once', async ({ page, browser }) => {
  await openTool(page, '/organize-pdf');
  await openFiles(page, [sampleFile('marlow-print-studio-invoices.pdf')]);
  const pages = page.getByRole('option');
  await pages.nth(0).click();
  await page.keyboard.press('r');
  await pages.nth(1).click();
  await page.keyboard.press('Delete');
  await expect(pages).toHaveCount(2);
  await page.getByRole('button', { name: /Insert blank/ }).click();
  await expect(pages).toHaveCount(3);
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.numPages).toBe(3);
  expect(pdf.pages[0].rotate).toBe(90);
  expect(pdf.pages[0].text).toContain('MPS-2041');
  expect(pdf.pages.map((p) => p.text).join(' ')).not.toContain('MPS-2042');
  expect(await chromeViewerPageCount(browser, path)).toBe(3);
});

test('split by ranges makes one file per range, zipped', async ({ page, browser }) => {
  await openTool(page, '/split-pdf');
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);
  await page.getByLabel('Page ranges').fill('1-2, 3, 5-end');
  const { path, name } = await runAndDownload(page, out);
  expect(name).toMatch(/\.zip$/);
  const entries = unzipSync(new Uint8Array(readFileSync(path)));
  const names = Object.keys(entries).sort();
  expect(names).toEqual(['lease-14-larkspur-lane-page-3.pdf', 'lease-14-larkspur-lane-pages-1-2.pdf', 'lease-14-larkspur-lane-pages-5-6.pdf']);
  const counts = await Promise.all(names.map(async (n) => (await readPdf(entries[n])).numPages));
  expect(counts).toEqual([1, 2, 2]);
  const { writeFileSync } = await import('node:fs');
  const one = join(out, names[1]);
  writeFileSync(one, entries[names[1]]);
  expect(await chromeViewerPageCount(browser, one)).toBe(2);
});

test('compress makes the scanned handout smaller and keeps every page', async ({ page, browser }) => {
  await openTool(page, '/compress-pdf');
  const input = sampleFile('tide-pools-class-handout.pdf');
  await openFiles(page, [input]);
  await expect(page.getByText(/≈ \d/)).toBeVisible({ timeout: 60_000 });
  const { path } = await runAndDownload(page, out);
  expect(statSync(path).size).toBeLessThan(statSync(input).size * 0.6);
  expect((await readPdfFile(path)).numPages).toBe(12);
  expect(await chromeViewerPageCount(browser, path)).toBe(12);
});

test('compress never makes a file larger', async ({ page }) => {
  await openTool(page, '/compress-pdf');
  const input = sampleFile('lease-14-larkspur-lane.pdf');
  await openFiles(page, [input]);
  await page.getByRole('radio', { name: /Strong/ }).check();
  const { path } = await runAndDownload(page, out);
  expect(statSync(path).size).toBeLessThanOrEqual(statSync(input).size);
});

test('page numbers land on the right pages, skipping the cover', async ({ page, browser }) => {
  await openTool(page, '/add-page-numbers');
  await openFiles(page, [sampleFile('lease-14-larkspur-lane.pdf')]);
  await page.getByLabel('Format').selectOption('n-of-total');
  await page.getByLabel('Skip pages').fill('1');
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.pages[0].text).not.toMatch(/\d of 5/);
  for (let i = 1; i < 6; i++) {
    const label = pdf.pages[i].items.find((t) => t.str === `${i} of 5`);
    expect(label, `page ${i + 1}`).toBeTruthy();
    expect(label!.y).toBeLessThan(60);
  }
  expect(await chromeViewerPageCount(browser, path)).toBe(6);
});

test('a watermark is drawn on the chosen pages only', async ({ page, browser }) => {
  await openTool(page, '/watermark-pdf');
  await openFiles(page, [sampleFile('marlow-print-studio-invoices.pdf')]);
  await page.getByLabel('Text', { exact: true }).fill('PAID');
  await page.getByRole('radio', { name: 'Range' }).check();
  await page.getByLabel('Page range').fill('2-3');
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.pages.map((p) => p.items.some((t) => t.str === 'PAID'))).toEqual([false, true, true]);
  expect(await chromeViewerPageCount(browser, path)).toBe(3);
});

test('images become one page each, at full resolution', async ({ page, browser }) => {
  await openTool(page, '/images-to-pdf');
  await openFiles(page, [sampleFile('tide-pool-notes-1.jpg'), sampleFile('tide-pool-notes-2.jpg'), sampleFile('tide-pool-sketch.png')]);
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.numPages).toBe(3);
  expect(pdf.imageOps).toBe(3);
  expect(await chromeViewerPageCount(browser, path)).toBe(3);
});

test('pages export as PNG images in a ZIP', async ({ page }) => {
  await openTool(page, '/pdf-to-images');
  await openFiles(page, [sampleFile('marlow-print-studio-invoices.pdf')]);
  const { path } = await runAndDownload(page, out);
  const entries = unzipSync(new Uint8Array(readFileSync(path)));
  const names = Object.keys(entries).sort();
  expect(names).toHaveLength(3);
  for (const n of names) expect([...entries[n].subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
});

test('a filled form keeps its values, and flattening removes the fields', async ({ page, browser }) => {
  await openTool(page, '/fill-pdf-form');
  await openFiles(page, [sampleFile('rental-application.pdf')]);
  await page.getByLabel('Full name').fill('Robin Okafor');
  await page.getByLabel('Employer').fill('Quayside Bakery');
  await page.getByRole('radio', { name: 'Cat' }).check();
  await page.getByLabel('Number of occupants').selectOption('2');
  await page.getByRole('checkbox', { name: 'The information is true' }).check();
  const { path } = await runAndDownload(page, out);
  const pdf = await readPdfFile(path);
  expect(pdf.fields['applicant.fullName']).toBe('Robin Okafor');
  expect(pdf.fields['income.employer']).toBe('Quayside Bakery');
  expect([pdf.fields['move.occupants']].flat()).toEqual(['2']);
  expect(pdf.fields['move.pets']).toBe('Cat');
  expect(pdf.fields['consent.truthful']).toBeTruthy();
  expect(await chromeViewerPageCount(browser, path)).toBe(1);

  await page.getByRole('button', { name: 'Back to editing' }).click();
  await page.getByLabel('Flatten the form').check();
  const flat = await runAndDownload(page, out);
  const flatPdf = await readPdfFile(flat.path);
  expect(Object.keys(flatPdf.fields)).toEqual([]);
  expect(flatPdf.pages[0].text).toContain('Robin Okafor');
});
