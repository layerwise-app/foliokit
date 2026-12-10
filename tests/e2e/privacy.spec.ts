import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Request } from '@playwright/test';
import { openFiles, openTool, runAndDownload, sampleFile } from './helpers';

// Each case opens real files, runs the tool, and downloads the result, while
// every request from the page and its workers is recorded.
const cases: { path: string; files: string[]; before?: (page: import('@playwright/test').Page) => Promise<void> }[] = [
  { path: '/merge-pdf', files: ['lease-14-larkspur-lane.pdf', 'marlow-print-studio-invoices.pdf'] },
  { path: '/compress-pdf', files: ['tide-pools-class-handout.pdf'] },
  { path: '/pdf-to-images', files: ['marlow-print-studio-invoices.pdf'] },
  { path: '/images-to-pdf', files: ['tide-pool-notes-1.jpg', 'tide-pool-sketch.png'] },
  {
    path: '/fill-pdf-form',
    files: ['rental-application.pdf'],
    before: async (page) => {
      await page.getByLabel('Full name').fill('Robin Okafor');
    }
  }
];

for (const c of cases) {
  test(`${c.path}: no request leaves the page after a file is opened`, async ({ page, context }) => {
    const out = mkdtempSync(join(tmpdir(), 'foliokit-e2e-'));
    await openTool(page, c.path);
    const requests: Request[] = [];
    context.on('request', (r) => requests.push(r));
    await openFiles(page, c.files.map(sampleFile));
    await c.before?.(page);
    await runAndDownload(page, out);
    // blob: and data: URLs never leave the device; anything else would.
    const network = requests.filter((r) => /^https?:/.test(r.url()));
    expect(network.map((r) => `${r.method()} ${r.url()}`)).toEqual([]);
    expect(requests.filter((r) => (r.postDataBuffer()?.length ?? 0) > 0)).toEqual([]);
    await page.getByRole('button', { name: 'Back to editing' }).click();
    await expect(page.getByTestId('network-count')).toHaveText('0');
  });
}
