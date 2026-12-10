import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/engine/pdf/assemble';
import { openPdf, PdfOpenError } from '../../src/engine/pdf/load';
import { INVOICES, LEASE, readWithPdfjs, sample } from '../helpers/fixtures';

const invoiceNo = (text: string) => text.match(/MPS-20\d\d/)?.[0];

describe('merge', () => {
  it('combines files in grid order with rotations and file bookmarks', async () => {
    const lease = { name: 'lease-14-larkspur-lane.pdf', bytes: sample(LEASE) };
    const invoices = { name: 'invoices.pdf', bytes: sample(INVOICES) };
    const out = await assemble(
      [lease, invoices],
      [
        { kind: 'page', source: 1, index: 2, rotate: 0 },
        { kind: 'page', source: 0, index: 0, rotate: 90 },
        { kind: 'page', source: 1, index: 0, rotate: 180 },
        { kind: 'page', source: 0, index: 5, rotate: 0 },
        { kind: 'page', source: 1, index: 1, rotate: 270 }
      ],
      { bookmarks: true }
    );
    const read = await readWithPdfjs(out);
    expect(read.numPages).toBe(5);
    expect(invoiceNo(read.pages[0].text)).toBe('MPS-2043');
    expect(read.pages[1].text).toContain('Residential Lease Agreement');
    expect(invoiceNo(read.pages[2].text)).toBe('MPS-2041');
    expect(read.pages[3].text).toContain('Signatures');
    expect(invoiceNo(read.pages[4].text)).toBe('MPS-2042');
    expect(read.pages.map((p) => p.rotate)).toEqual([0, 90, 180, 0, 270]);

    // One bookmark per file, in the order the files first appear.
    expect(read.outline.map((o) => o.title)).toEqual(['invoices', 'lease-14-larkspur-lane']);
    const leaseMarks = read.outline[1].items.map((o) => o.title);
    // Only bookmarks for kept pages survive (page 1 and the signature page).
    expect(leaseMarks).toContain('1. Parties');
    expect(leaseMarks).toContain('Signatures');
    expect(leaseMarks).not.toContain('8. Maintenance and repairs');
  });

  it('keeps every page when all are merged', async () => {
    const a = { name: 'a.pdf', bytes: sample(LEASE) };
    const b = { name: 'b.pdf', bytes: sample(INVOICES) };
    const pages = [
      ...Array.from({ length: 6 }, (_, i) => ({ kind: 'page' as const, source: 0, index: i, rotate: 0 })),
      ...Array.from({ length: 3 }, (_, i) => ({ kind: 'page' as const, source: 1, index: i, rotate: 0 }))
    ];
    const read = await readWithPdfjs(await assemble([a, b], pages, { bookmarks: true }));
    expect(read.numPages).toBe(9);
    expect(read.outline[0].items.length).toBeGreaterThan(10);
  });
});

describe('organize', () => {
  it('reorders, rotates, deletes, and inserts blank pages in one pass', async () => {
    const out = await assemble(
      [{ name: 'invoices.pdf', bytes: sample(INVOICES) }],
      [
        { kind: 'page', source: 0, index: 2, rotate: 90 },
        { kind: 'blank', width: 595.28, height: 841.89 },
        { kind: 'page', source: 0, index: 0, rotate: -90 }
      ]
    );
    const read = await readWithPdfjs(out);
    expect(read.numPages).toBe(3);
    expect(invoiceNo(read.pages[0].text)).toBe('MPS-2043');
    expect(read.pages[1].text.trim()).toBe('');
    expect(invoiceNo(read.pages[2].text)).toBe('MPS-2041');
    expect(read.pages.map((p) => p.rotate)).toEqual([90, 0, 270]);
    expect(read.pages.some((p) => p.text.includes('MPS-2042'))).toBe(false);
  });

  it('adds rotation to a page that is already rotated', async () => {
    const doc = await PDFDocument.load(sample(LEASE));
    doc.getPage(0).setRotation(degrees(90));
    const rotated = await doc.save();
    const out = await assemble([{ name: 'r.pdf', bytes: rotated }], [{ kind: 'page', source: 0, index: 0, rotate: 90 }]);
    const read = await readWithPdfjs(out);
    expect(read.pages[0].rotate).toBe(180);
  });

  it('prunes bookmarks that point at deleted pages', async () => {
    const out = await assemble(
      [{ name: 'lease.pdf', bytes: sample(LEASE) }],
      [0, 5].map((index) => ({ kind: 'page' as const, source: 0, index, rotate: 0 }))
    );
    const read = await readWithPdfjs(out);
    const titles = read.outline.map((o) => o.title);
    expect(titles).toContain('1. Parties');
    expect(titles).toContain('Signatures');
    expect(titles).not.toContain('9. Pets');
  });
});

describe('encrypted files', () => {
  async function encrypted() {
    const doc = await PDFDocument.load(sample(LEASE));
    doc.encrypt({ userPassword: 'larkspur', ownerPassword: 'owner-secret' });
    return doc.save();
  }

  it('asks for a password, rejects a wrong one, and opens with the right one', async () => {
    const bytes = await encrypted();
    await expect(openPdf(bytes)).rejects.toMatchObject({ code: 'needs-password' });
    await expect(openPdf(bytes, 'nope')).rejects.toMatchObject({ code: 'wrong-password' });
    const doc = await openPdf(bytes, 'larkspur');
    expect(doc.getPageCount()).toBe(6);
  });

  it('writes an unlocked copy that opens without the password', async () => {
    const bytes = await encrypted();
    const out = await assemble(
      [{ name: 'locked.pdf', bytes, password: 'larkspur' }],
      [{ kind: 'page', source: 0, index: 0, rotate: 0 }]
    );
    const read = await readWithPdfjs(out);
    expect(read.pages[0].text).toContain('Residential Lease Agreement');
  });

  it('explains files that are not PDFs or are damaged', async () => {
    await expect(openPdf(new TextEncoder().encode('hello'))).rejects.toBeInstanceOf(PdfOpenError);
    await expect(openPdf(new TextEncoder().encode('hello'))).rejects.toMatchObject({ code: 'not-pdf' });
    const broken = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF');
    await expect(openPdf(broken)).rejects.toBeInstanceOf(PdfOpenError);
  });
});
