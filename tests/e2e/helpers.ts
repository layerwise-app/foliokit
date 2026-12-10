import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const samplesDir = resolve('public/samples');
export const sampleFile = (name: string) => join(samplesDir, name);

/** Opens a tool page and waits until its workers are up. */
export async function openTool(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Try with sample files' })).toBeEnabled();
}

/** Opens files through the page's own file input. */
export async function openFiles(page: Page, files: string[]) {
  await page.locator('input[type=file]').setInputFiles(files);
  await waitForPages(page);
}

export async function waitForPages(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('main [role=option], main [data-page-stage]').first()).toBeVisible();
}

/** Runs the tool with ⌘/Ctrl-S, then downloads the result the same way. */
export async function runAndDownload(page: Page, outDir: string): Promise<{ path: string; name: string }> {
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Done · made on this device')).toBeVisible({ timeout: 90_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
  const path = join(outDir, download.suggestedFilename());
  await download.saveAs(path);
  return { path, name: download.suggestedFilename() };
}

export type PdfSummary = {
  numPages: number;
  pages: { rotate: number; width: number; height: number; text: string; items: { str: string; x: number; y: number }[] }[];
  fields: Record<string, unknown>;
  imageOps: number;
  pathOps: number;
};

/** Parses a PDF with pdf.js (the same engine Firefox uses). */
export async function readPdf(bytes: Uint8Array): Promise<PdfSummary> {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false });
  const doc = await task.promise;
  const pages: PdfSummary['pages'] = [];
  const fields: Record<string, unknown> = {};
  let imageOps = 0;
  let pathOps = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    const content = await p.getTextContent();
    const items = content.items.flatMap((it) => ('str' in it ? [{ str: it.str, x: it.transform[4], y: it.transform[5] }] : []));
    pages.push({ rotate: p.rotate, width: vp.width, height: vp.height, text: items.map((t) => t.str).join(' '), items });
    for (const a of await p.getAnnotations()) if (a.fieldName) fields[a.fieldName] = a.fieldValue ?? a.buttonValue;
    const ops = await p.getOperatorList();
    for (const fn of ops.fnArray) {
      if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) imageOps++;
      if (fn === OPS.constructPath) pathOps++;
    }
  }
  const numPages = doc.numPages;
  await task.destroy();
  return { numPages, pages, fields, imageOps, pathOps };
}

export const readPdfFile = (path: string) => readPdf(new Uint8Array(readFileSync(path)));

/**
 * Opens a PDF in headless Chrome's own PDF viewer and returns the page count
 * it shows, or throws when the viewer reports an error.
 */
export async function chromeViewerPageCount(browser: Browser, path: string): Promise<number> {
  const page = await browser.newPage();
  try {
    await page.goto(`file://${resolve(path)}`);
    const viewer = await expect
      .poll(() => page.frames().find((f) => f.url().startsWith('chrome-extension://')) ?? null, { timeout: 15_000 })
      .not.toBeNull()
      .then(() => page.frames().find((f) => f.url().startsWith('chrome-extension://'))!);
    let total = '';
    await expect
      .poll(
        async () => {
          const r = await viewer.evaluate(() => {
            const root = document.querySelector('pdf-viewer')?.shadowRoot;
            const selector = root?.querySelector('viewer-toolbar')?.shadowRoot?.querySelector('viewer-page-selector')?.shadowRoot;
            return { error: !!root?.querySelector('viewer-error-dialog'), total: selector?.querySelector('#pagelength')?.textContent ?? '' };
          });
          if (r.error) throw new Error(`Chrome's PDF viewer couldn't open ${path}`);
          total = r.total;
          return Number(total) > 0;
        },
        { timeout: 15_000 }
      )
      .toBe(true);
    return Number(total);
  } finally {
    await page.close();
  }
}
