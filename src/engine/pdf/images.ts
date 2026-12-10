import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { setProducer } from './assemble';
import { silentContext, type JobContext } from './context';
import { savePdf } from './load';

export type PageSizeOption = 'a4' | 'letter' | 'fit';
export type OrientationOption = 'portrait' | 'landscape' | 'auto';
export type MarginOption = 'none' | 'small' | 'large';

export type ImagesToPdfOptions = {
  pageSize: PageSizeOption;
  orientation: OrientationOption;
  margin: MarginOption;
};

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

export const PAGE_SIZES = {
  a4: { width: 595.28, height: 841.89, label: 'A4' },
  letter: { width: 612, height: 792, label: 'Letter' }
} as const;

export const MARGINS: Record<MarginOption, number> = { none: 0, small: 18, large: 54 };

export type ImagePageLayout = {
  pageWidth: number;
  pageHeight: number;
  /** The image's displayed box on the page, origin bottom-left. */
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Page size and image box for one image; the preview uses the same math. */
export function layoutImagePage(
  image: { width: number; height: number; rotate: number },
  options: ImagesToPdfOptions
): ImagePageLayout {
  const turned = image.rotate === 90 || image.rotate === 270;
  const imgW = turned ? image.height : image.width;
  const imgH = turned ? image.width : image.height;
  const margin = MARGINS[options.margin];

  let pageWidth: number;
  let pageHeight: number;
  if (options.pageSize === 'fit') {
    // 96 px per inch, the usual screen density.
    pageWidth = imgW * 0.75 + margin * 2;
    pageHeight = imgH * 0.75 + margin * 2;
  } else {
    const base = PAGE_SIZES[options.pageSize];
    const landscape =
      options.orientation === 'landscape' || (options.orientation === 'auto' && imgW > imgH);
    pageWidth = landscape ? base.height : base.width;
    pageHeight = landscape ? base.width : base.height;
  }

  const boxW = pageWidth - margin * 2;
  const boxH = pageHeight - margin * 2;
  const scale = Math.min(boxW / imgW, boxH / imgH);
  const width = imgW * scale;
  const height = imgH * scale;
  return {
    pageWidth,
    pageHeight,
    x: margin + (boxW - width) / 2,
    y: margin + (boxH - height) / 2,
    width,
    height
  };
}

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
