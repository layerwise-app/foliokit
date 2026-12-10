import { PDFDocument, PDFName, PDFRawStream, PDFDict, decodePDFRawStream, degrees } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { fillForm, readForm } from '../../src/engine/pdf/forms';
import { imagesToPdf, layoutImagePage } from '../../src/engine/pdf/images';
import { tileCenters } from '../../src/engine/pdf/layout';
import { sniffImage } from '../../src/engine/pdf/image-files';
import { addPageNumbers, addWatermark, applyPlacements, pageNumberLabels } from '../../src/engine/pdf/stamp';
import { APPLICATION, INVOICES, LEASE, readWithPdfjs, sample } from '../helpers/fixtures';

const numberOptions = { position: 'br' as const, start: 1, format: 'n-of-total' as const, fontSize: 11, skip: '1' };

describe('page numbers', () => {
  it('labels pages, skipping without counting skipped pages', () => {
    expect(pageNumberLabels(4, { ...numberOptions, skip: '1' })).toEqual([null, '1 of 3', '2 of 3', '3 of 3']);
    expect(pageNumberLabels(3, { ...numberOptions, skip: '', format: 'page-n', start: 5 })).toEqual(['Page 5', 'Page 6', 'Page 7']);
  });

  it('puts numbers on the right pages, in the bottom-right corner', async () => {
    const out = await addPageNumbers(sample(LEASE), undefined, numberOptions);
    const read = await readWithPdfjs(out);
    expect(read.pages[0].text).not.toMatch(/\d of 5/);
    for (let i = 1; i < 6; i++) {
      const item = read.pages[i].items.find((it) => it.str === `${i} of 5`);
      expect(item, `page ${i + 1}`).toBeTruthy();
      expect(item!.x).toBeGreaterThan(read.pages[i].width / 2);
      expect(item!.y).toBeGreaterThan(read.pages[i].height - 60);
    }
  });

  it('follows the page as displayed when the page is rotated', async () => {
    const doc = await PDFDocument.load(sample(LEASE));
    doc.getPage(0).setRotation(degrees(90));
    const out = await addPageNumbers(await doc.save(), undefined, { ...numberOptions, skip: '', position: 'tl', format: 'n' });
    const read = await readWithPdfjs(out);
    const page = read.pages[0];
    expect(page.width).toBeGreaterThan(page.height); // landscape as displayed
    const item = page.items.find((it) => it.str === '1')!;
    expect(item.x).toBeLessThan(80);
    expect(item.y).toBeLessThan(80);
  });
});

describe('watermark', () => {
  it('stamps only the chosen pages', async () => {
    const out = await addWatermark(sample(INVOICES), undefined, {
      kind: 'text',
      text: 'DRAFT',
      fontSize: 72,
      color: '#d33',
      imageScale: 0.4,
      opacity: 0.3,
      angle: 45,
      position: 'mc',
      tiled: false,
      pages: [1, 2]
    });
    const read = await readWithPdfjs(out);
    expect(read.pages[0].text).not.toContain('DRAFT');
    expect(read.pages[1].text).toContain('DRAFT');
    expect(read.pages[2].text).toContain('DRAFT');
  });

  it('tiles copies across the page', async () => {
    const out = await addWatermark(sample(INVOICES), undefined, {
      kind: 'text',
      text: 'COPY',
      fontSize: 28,
      color: '#555555',
      imageScale: 0.4,
      opacity: 0.2,
      angle: 30,
      position: 'mc',
      tiled: true,
      pages: [0]
    });
    const read = await readWithPdfjs(out);
    expect(read.pages[0].items.filter((i) => i.str === 'COPY').length).toBeGreaterThan(6);
  });

  it('tiles the default CONFIDENTIAL as a centred grid on Letter', async () => {
    // 64 pt Helvetica Bold "CONFIDENTIAL" is about 476 pt wide and 46 pt tall.
    const w = 476;
    const h = 46;
    const centers = tileCenters(612, 792, w, h, 45);
    expect(centers.length).toBeGreaterThanOrEqual(5);
    // Every copy's centre is on the page, so no stray letters at the edges.
    for (const c of centers) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(612);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(792);
    }
    // One copy sits on the page centre and the rest are spread around it.
    expect(centers.some((c) => Math.hypot(c.x - 306, c.y - 396) < 1)).toBe(true);
    expect(centers.some((c) => c.y > 396 + 100)).toBe(true);
    expect(centers.some((c) => c.y < 396 - 100)).toBe(true);
    // Neighbouring rows are at least the text height plus a gap apart.
    for (let i = 0; i < centers.length; i++) {
      for (let j = i + 1; j < centers.length; j++) {
        expect(Math.hypot(centers[i].x - centers[j].x, centers[i].y - centers[j].y)).toBeGreaterThan(h + 30);
      }
    }

    const out = await addWatermark(sample(INVOICES), undefined, {
      kind: 'text',
      text: 'CONFIDENTIAL',
      fontSize: 64,
      color: '#d33',
      imageScale: 0.4,
      opacity: 0.2,
      angle: 45,
      position: 'mc',
      tiled: true,
      pages: [0]
    });
    // Count the drawn copies in the page's content (pdf.js text extraction
    // trims glyphs that fall off the page, so it can't count them).
    const doc = await PDFDocument.load(out);
    const page = doc.getPage(0);
    const contents = page.node.Contents();
    const streams = contents && 'asArray' in contents ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
    const ops = streams
      .map((st) => new TextDecoder('latin1').decode(decodePDFRawStream(st as PDFRawStream).decode()))
      .join('\n');
    const hex = `<${Buffer.from('CONFIDENTIAL', 'latin1').toString('hex').toUpperCase()}>`;
    const drawn = ops.split(hex).length - 1 + (ops.split('(CONFIDENTIAL)').length - 1);
    const { width, height } = page.getSize();
    expect(drawn).toBe(tileCenters(width, height, w, h, 45).length);
  });
});

describe('sign', () => {
  const pathAsset = {
    kind: 'path' as const,
    d: 'M 10 40 C 30 0, 60 80, 90 30 C 110 0, 140 60, 170 35 L 172 40 C 140 68, 110 8, 92 38 C 62 88, 30 8, 12 44 Z',
    width: 180,
    height: 80,
    color: '#1b2a6b'
  };

  it('keeps a drawn signature as vector paths, with no image', async () => {
    const out = await applyPlacements(sample(LEASE), undefined, [
      { kind: 'asset', asset: pathAsset, pageIndex: 5, x: 0.12, y: 0.3, width: 0.3, height: 0.08 },
      { kind: 'text', text: 'March 4, 2026', color: '#111111', pageIndex: 5, x: 0.62, y: 0.32, width: 0.2, height: 0.03 }
    ]);
    const doc = await PDFDocument.load(out);
    const page = doc.getPage(5);
    const xobjects = page.node.Resources()?.lookup(PDFName.of('XObject'));
    const images = xobjects instanceof PDFDict ? xobjects.entries().length : 0;
    expect(images).toBe(0);
    // The page content draws curves ("c") and fills them ("f").
    const contents = page.node.Contents();
    const streams = contents && 'asArray' in contents ? contents.asArray() : [contents];
    const { inflateSync } = await import('fflate');
    const text = streams
      .map((ref) => doc.context.lookup(ref as never) as PDFRawStream)
      .map((s) => {
        const raw = s.getContents();
        try {
          return new TextDecoder('latin1').decode(inflateSync(raw.subarray(2)));
        } catch {
          return new TextDecoder('latin1').decode(raw);
        }
      })
      .join('\n');
    expect(text).toMatch(/ c\n/);
    expect(text).toMatch(/\bf\n/);
    const read = await readWithPdfjs(out);
    expect(read.pages[5].text).toContain('March 4, 2026');
  });

  it('embeds an image signature at its full resolution', async () => {
    const png = sample('tide-pool-sketch.png');
    const header = sniffImage(png);
    const out = await applyPlacements(sample(LEASE), undefined, [
      {
        kind: 'asset',
        asset: { kind: 'image', bytes: png, mime: 'image/png', width: header.width, height: header.height },
        pageIndex: 0,
        x: 0.6,
        y: 0.8,
        width: 0.15,
        height: 0.1
      }
    ]);
    const doc = await PDFDocument.load(out);
    const widths: number[] = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFRawStream && obj.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image') && obj.dict.has(PDFName.of('SMask'))) {
        widths.push(Number(obj.dict.lookup(PDFName.of('Width'))?.toString()));
      }
    }
    expect(widths).toContain(header.width);
  });
});

describe('fill form', () => {
  it('finds every field with a readable label and its page position', async () => {
    const form = await readForm(sample(APPLICATION));
    const byName = Object.fromEntries(form.fields.map((f) => [f.name, f]));
    expect(form.fields.length).toBe(13);
    expect(byName['applicant.fullName'].label).toBe('Full name');
    expect(byName['applicant.currentAddress'].multiline).toBe(true);
    expect(byName['move.pets'].type).toBe('radio');
    expect(byName['move.pets'].options).toEqual(['None', 'Cat', 'Dog', 'Other']);
    // Each radio button is tied to the option it selects, by name.
    expect(byName['move.pets'].widgets.map((x: { option?: string }) => x.option)).toEqual(['None', 'Cat', 'Dog', 'Other']);
    expect(byName['move.occupants'].type).toBe('dropdown');
    expect(byName['consent.creditCheck'].type).toBe('checkbox');
    const w = byName['applicant.fullName'].widgets[0];
    expect(w.pageIndex).toBe(0);
    expect(w.y).toBeGreaterThan(0.1);
    expect(w.y).toBeLessThan(0.3);
  });

  it('fills text, checkboxes, radios, and dropdowns', async () => {
    const values = {
      'applicant.fullName': 'Robin Okafor',
      'applicant.email': 'robin.okafor@example.com',
      'move.occupants': '2',
      'move.pets': 'Cat',
      'consent.creditCheck': true,
      'consent.petPolicy': false
    };
    const out = await fillForm(sample(APPLICATION), undefined, values, false);
    const form = await readForm(out);
    const byName = Object.fromEntries(form.fields.map((f) => [f.name, f.value]));
    expect(byName['applicant.fullName']).toBe('Robin Okafor');
    expect(byName['move.occupants']).toBe('2');
    expect(byName['move.pets']).toBe('Cat');
    expect(byName['consent.creditCheck']).toBe(true);
    expect(byName['consent.petPolicy']).toBe(false);
    const read = await readWithPdfjs(out);
    expect(Object.keys(read.fields ?? {})).toContain('applicant.fullName');
  });

  it('flattens answers into the page', async () => {
    const out = await fillForm(sample(APPLICATION), undefined, { 'applicant.fullName': 'Robin Okafor' }, true);
    const form = await readForm(out);
    expect(form.fields).toHaveLength(0);
    const read = await readWithPdfjs(out);
    expect(read.pages[0].text).toContain('Robin Okafor');
  });

  // Acrobat forms often set multi-line fields to an automatic size ("0 Tf").
  async function autoSizeForm() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const notes = doc.getForm().createTextField('notes');
    notes.enableMultiline();
    notes.addToPage(page, { x: 72, y: 560, width: 320, height: 80 });
    notes.acroField.setDefaultAppearance('/Helv 0 Tf 0 g');
    // Saving normally would make pdf-lib replace "0 Tf" with a computed size.
    return doc.save({ updateFieldAppearances: false });
  }

  function appearanceText(bytes: Uint8Array, doc: PDFDocument) {
    const widget = doc.getForm().getTextField('notes').acroField.getWidgets()[0];
    const ap = widget.dict.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N')) as PDFRawStream;
    void bytes;
    return new TextDecoder('latin1').decode(decodePDFRawStream(ap).decode());
  }

  it('keeps every line of an auto-size multi-line field at a readable size', async () => {
    const out = await fillForm(await autoSizeForm(), undefined, { notes: 'Line one\nLine two' }, false);
    const doc = await PDFDocument.load(out);
    const content = appearanceText(out, doc);
    const hex = (t: string) => `<${Buffer.from(t, 'latin1').toString('hex').toUpperCase()}>`;
    expect(content).toContain(hex('Line one'));
    expect(content).toContain(hex('Line two'));
    const size = Number(content.match(/(\d*\.?\d+) Tf/)![1]);
    expect(size).toBeGreaterThanOrEqual(6);
    expect(size).toBeLessThanOrEqual(12);
    // Both baselines sit inside the 80 pt box.
    const baselines = [...content.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)].map((m) => Number(m[1]));
    expect(baselines).toHaveLength(2);
    for (const y of baselines) expect(y).toBeGreaterThan(0);
  });

  it('keeps both lines when an auto-size multi-line field is flattened', async () => {
    const out = await fillForm(await autoSizeForm(), undefined, { notes: 'Line one\nLine two' }, true);
    const read = await readWithPdfjs(out);
    const one = read.pages[0].items.find((i) => i.str.includes('Line one'));
    const two = read.pages[0].items.find((i) => i.str.includes('Line two'));
    expect(one && two).toBeTruthy();
    // Two lines, one under the other, at text size apart (not one huge line),
    // both inside the field (y is measured from the top of the page).
    expect(two!.y - one!.y).toBeGreaterThan(5);
    expect(two!.y - one!.y).toBeLessThan(20);
    for (const item of [one!, two!]) {
      expect(item.y).toBeGreaterThan(792 - 640);
      expect(item.y).toBeLessThan(792 - 560);
    }
  });
});

describe('images to PDF', () => {
  it('lays out pages by size, orientation, and margin', () => {
    const wide = { width: 4000, height: 3000, rotate: 0 };
    const a4auto = layoutImagePage(wide, { pageSize: 'a4', orientation: 'auto', margin: 'small' });
    expect(a4auto.pageWidth).toBeGreaterThan(a4auto.pageHeight);
    const portrait = layoutImagePage(wide, { pageSize: 'letter', orientation: 'portrait', margin: 'large' });
    expect(portrait.pageWidth).toBe(612);
    expect(portrait.x).toBeGreaterThanOrEqual(54);
    const fit = layoutImagePage({ width: 800, height: 600, rotate: 90 }, { pageSize: 'fit', orientation: 'auto', margin: 'none' });
    expect([fit.pageWidth, fit.pageHeight]).toEqual([450, 600]);
  });

  it('makes one page per image, keeping full resolution', async () => {
    const jpg = sample('tide-pool-notes-1.jpg');
    const png = sample('tide-pool-sketch.png');
    const j = sniffImage(jpg);
    const p = sniffImage(png);
    const out = await imagesToPdf(
      [
        { name: 'a.jpg', kind: 'jpeg', bytes: jpg, width: j.width, height: j.height, rotate: 0 },
        { name: 'b.png', kind: 'png', bytes: png, width: p.width, height: p.height, rotate: 90 }
      ],
      { pageSize: 'a4', orientation: 'auto', margin: 'small' }
    );
    const read = await readWithPdfjs(out);
    expect(read.numPages).toBe(2);
    const doc = await PDFDocument.load(out);
    const widths = doc.context
      .enumerateIndirectObjects()
      .filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image'))
      .map(([, o]) => Number((o as PDFRawStream).dict.lookup(PDFName.of('Width'))?.toString()));
    expect(widths).toContain(j.width);
    expect(widths).toContain(p.width);
  });
});
