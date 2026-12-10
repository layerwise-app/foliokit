import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { fillForm, readForm } from '../../src/engine/pdf/forms';
import { AUTO_SIZE_MIN, fitMultiline } from '../../src/engine/pdf/text-fit';

async function helvetica() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  return (text: string, size: number) => font.widthOfTextAtSize(text, size);
}

/** A form with one auto-size (0 Tf) multi-line field, 320 × 40 pt. */
async function shortAutoField() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const notes = doc.getForm().createTextField('notes');
  notes.enableMultiline();
  notes.addToPage(page, { x: 72, y: 600, width: 320, height: 40 });
  notes.acroField.setDefaultAppearance('/Helv 0 Tf 0 g');
  return doc.save({ updateFieldAppearances: false });
}

const sixLines = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].join('\n');

describe('fitting multi-line text', () => {
  it('shrinks to fit when it can', async () => {
    const fit = fitMultiline('Line one\nLine two', { width: 320, height: 80 }, await helvetica());
    expect(fit.fits).toBe(true);
    expect(fit.size).toBe(11);
  });

  it('says when six lines cannot fit a 40 pt box, even at the smallest size', async () => {
    const fit = fitMultiline(sixLines, { width: 320, height: 40 }, await helvetica());
    expect(fit.size).toBe(AUTO_SIZE_MIN);
    expect(fit.fits).toBe(false);
    expect(fit.lines).toBe(6);
    expect(fit.visibleLines).toBe(5);
  });

  it('uses a fixed size when the field sets one', async () => {
    const fit = fitMultiline(sixLines, { width: 320, height: 40 }, await helvetica(), 10);
    expect(fit.size).toBe(10);
    expect(fit.visibleLines).toBe(3);
  });

  it('reports automatic size to the form panel, and fills at the smallest size', async () => {
    const bytes = await shortAutoField();
    const info = await readForm(bytes);
    expect(info.fields[0].fontSize).toBe(0);
    const out = await fillForm(bytes, undefined, { notes: sixLines }, false);
    const after = await readForm(out);
    expect(after.fields[0].fontSize).toBe(AUTO_SIZE_MIN);
  });
});
