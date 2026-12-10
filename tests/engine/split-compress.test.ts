import { describe, expect, it } from 'vitest';
import { config } from '../../src/foliokit.config';
import { analyzeCompression, compressPdf } from '../../src/engine/pdf/compress';
import { parseRanges } from '../../src/engine/pdf/geometry';
import { planSplit, splitPdf } from '../../src/engine/pdf/split';
import { HANDOUT, INVOICES, LEASE, nodeCodec, readWithPdfjs, sample } from '../helpers/fixtures';

describe('page ranges', () => {
  it('parses ranges with end, open ends, and spaces', () => {
    expect(parseRanges('1-3, 4, 7-end', 9).ranges).toEqual([[0, 1, 2], [3], [6, 7, 8]]);
    expect(parseRanges('8-', 9).ranges).toEqual([[7, 8]]);
    expect(parseRanges(' 2 ', 3).ranges).toEqual([[1]]);
  });

  it('explains bad ranges', () => {
    expect(parseRanges('', 5).error).toBeTruthy();
    expect(parseRanges('3-1', 5).error).toMatch(/backwards/);
    expect(parseRanges('1-9', 5).error).toMatch(/last page/);
    expect(parseRanges('a-b', 5).error).toBeTruthy();
    expect(parseRanges('0', 5).error).toBeTruthy();
  });
});

describe('split', () => {
  it('splits by ranges with the right pages in each file', async () => {
    const files = await splitPdf({ name: 'lease.pdf', bytes: sample(LEASE) }, { mode: 'ranges', ranges: '1-3, 4, 6-end' });
    expect(files.map((f) => f.name)).toEqual(['lease-pages-1-3.pdf', 'lease-page-4.pdf', 'lease-page-6.pdf']);
    const reads = await Promise.all(files.map((f) => readWithPdfjs(f.bytes)));
    expect(reads.map((r) => r.numPages)).toEqual([3, 1, 1]);
    expect(reads[0].pages[0].text).toContain('Residential Lease Agreement');
    expect(reads[2].pages[0].text).toContain('Signatures');
  });

  it('splits every N pages and one file per page', async () => {
    expect(planSplit({ mode: 'every', every: 4 }, 6).parts.map((p) => p.pages.length)).toEqual([4, 2]);
    const each = await splitPdf({ name: 'inv.pdf', bytes: sample(INVOICES) }, { mode: 'each' });
    expect(each).toHaveLength(3);
    const texts = await Promise.all(each.map(async (f) => (await readWithPdfjs(f.bytes)).pages[0].text));
    expect(texts.map((t) => t.match(/MPS-20\d\d/)?.[0])).toEqual(['MPS-2041', 'MPS-2042', 'MPS-2043']);
  });
});

describe('compress', () => {
  const levels = config.compression.levels;

  it('never makes a file larger, at any level', async () => {
    for (const name of [HANDOUT, INVOICES, LEASE]) {
      const input = sample(name);
      for (const level of Object.values(levels)) {
        const result = await compressPdf(input, undefined, level, nodeCodec);
        expect(result.bytes.length).toBeLessThanOrEqual(input.length);
        if (result.noSaving) expect(result.bytes).toBe(input);
      }
    }
  });

  it('shrinks scanned pages substantially and keeps every page', async () => {
    const input = sample(HANDOUT);
    const balanced = await compressPdf(input, undefined, levels.balanced, nodeCodec);
    const strong = await compressPdf(input, undefined, levels.strong, nodeCodec);
    expect(balanced.imagesRecoded).toBe(12);
    expect(balanced.bytes.length).toBeLessThan(input.length * 0.75);
    expect(strong.bytes.length).toBeLessThan(balanced.bytes.length);
    const read = await readWithPdfjs(strong.bytes);
    expect(read.numPages).toBe(12);
  });

  it('keeps text as text', async () => {
    const result = await compressPdf(sample(INVOICES), undefined, levels.strong, nodeCodec);
    const read = await readWithPdfjs(result.bytes);
    expect(read.pages[1].text).toContain('MPS-2042');
  });

  it('estimates sizes that stay within the input and order by level', async () => {
    const input = sample(HANDOUT);
    const analysis = await analyzeCompression(input, undefined, levels, nodeCodec);
    expect(analysis.imageCount).toBe(12);
    expect(analysis.estimates.light).toBeLessThanOrEqual(input.length);
    expect(analysis.estimates.balanced).toBeLessThan(analysis.estimates.light);
    expect(analysis.estimates.strong).toBeLessThan(analysis.estimates.balanced);
    // The estimate is within 35% of the real result.
    const real = await compressPdf(input, undefined, levels.balanced, nodeCodec);
    expect(Math.abs(analysis.estimates.balanced - real.bytes.length) / real.bytes.length).toBeLessThan(0.35);
  });
});
