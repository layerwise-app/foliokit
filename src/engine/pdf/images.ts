import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { setProducer } from './assemble';
import { silentContext, type JobContext } from './context';
import { savePdf } from './load';
import { layoutImagePage, type ImagesToPdfOptions } from './layout';

export { layoutImagePage, MARGINS, PAGE_SIZES } from './layout';
export type { ImagePageLayout, ImagesToPdfOptions, MarginOption, OrientationOption, PageSizeOption } from './layout';

export type ImageInput = {
  name: string;
  kind: 'jpeg' | 'png';
  bytes: Uint8Array;
  /** Pixel size as stored, before `rotate`. */
  width: number;
  height: number;
  /** Clockwise turn chosen by the visitor. */
  rotate: 0 | 90 | 180 | 270;
};

export async function imagesToPdf(
  images: ImageInput[],
  options: ImagesToPdfOptions,
  ctx: JobContext = silentContext
): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('Add at least one image.');
  const doc = await PDFDocument.create();
  setProducer(doc);

  for (let i = 0; i < images.length; i++) {
    ctx.progress((0.85 * i) / images.length, `Image ${i + 1} of ${images.length}`);
    await ctx.checkpoint();
    const img = images[i];
    const embedded = img.kind === 'jpeg' ? await doc.embedJpg(img.bytes) : await doc.embedPng(img.bytes);
    const layout = layoutImagePage(img, options);
    const page = doc.addPage([layout.pageWidth, layout.pageHeight]);
    const turned = img.rotate === 90 || img.rotate === 270;
    // Drawing size before the turn.
    const w = turned ? layout.height : layout.width;
    const h = turned ? layout.width : layout.height;
    // pdf-lib turns around the bottom-left corner, counter-clockwise.
    const anchor =
      img.rotate === 90
        ? { x: layout.x, y: layout.y + w }
        : img.rotate === 180
          ? { x: layout.x + w, y: layout.y + h }
          : img.rotate === 270
            ? { x: layout.x + h, y: layout.y }
            : { x: layout.x, y: layout.y };
    page.drawImage(embedded, {
      x: anchor.x,
      y: anchor.y,
      width: w,
      height: h,
      rotate: degrees(-img.rotate)
    });
  }
  ctx.progress(0.9, 'Writing the PDF');
  return savePdf(doc);
}
