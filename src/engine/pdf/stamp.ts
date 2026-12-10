import {
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage
} from '@cantoo/pdf-lib';
import { silentContext, type JobContext } from './context';
import {
  drawRotation,
  parsePageSelection,
  rotateVector,
  toUserSpace,
  visualFrame,
  type VisualFrame
} from './geometry';
import { openPdf, savePdf } from './load';

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Draws text whose baseline starts at visual point (vx, vy), turned by a
 * visual angle (counter-clockwise degrees).
 */
function drawVisualText(
  page: PDFPage,
  frame: VisualFrame,
  text: string,
  vx: number,
  vy: number,
  options: { font: PDFFont; size: number; color: Rgb; opacity?: number; angle?: number }
) {
  const { x, y } = toUserSpace(frame, vx, vy);
  page.drawText(text, {
    x,
    y,
    font: options.font,
    size: options.size,
    color: rgb(...options.color),
    opacity: options.opacity ?? 1,
    rotate: drawRotation(frame, options.angle ?? 0)
  });
}

// ---------------------------------------------------------------------------
// Page numbers

export type NumberPosition = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
export type NumberFormat = 'n' | 'page-n' | 'n-of-total';

export type PageNumberOptions = {
  position: NumberPosition;
  start: number;
  format: NumberFormat;
  fontSize: number;
  /** One-based pages to leave unnumbered, like "1" or "1-2". */
  skip: string;
};

export function formatPageNumber(format: NumberFormat, n: number, total: number) {
  if (format === 'page-n') return `Page ${n}`;
  if (format === 'n-of-total') return `${n} of ${total}`;
  return String(n);
}

/** The label each page gets (null = skipped), shared by preview and output. */
export function pageNumberLabels(pageCount: number, options: PageNumberOptions): (string | null)[] {
  const skip = options.skip.trim()
    ? new Set(parsePageSelection(options.skip, pageCount).pages)
    : new Set<number>();
  const numbered = Array.from({ length: pageCount }, (_, i) => i).filter((i) => !skip.has(i));
  const total = options.start - 1 + numbered.length;
  const labels: (string | null)[] = Array(pageCount).fill(null);
  numbered.forEach((page, k) => {
    labels[page] = formatPageNumber(options.format, options.start + k, total);
  });
  return labels;
}

/** Margin from the page edge for page numbers, in points. */
export function numberMargin(fontSize: number) {
  return Math.max(24, fontSize * 2.4);
}

export async function addPageNumbers(
  bytes: Uint8Array,
  password: string | undefined,
  options: PageNumberOptions,
  ctx: JobContext = silentContext
): Promise<Uint8Array> {
  const doc = await openPdf(bytes, password);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const labels = pageNumberLabels(pages.length, options);
  const size = options.fontSize;
  const margin = numberMargin(size);

  for (let i = 0; i < pages.length; i++) {
    if (i % 25 === 0) {
      ctx.progress(i / pages.length, `Page ${i + 1} of ${pages.length}`);
      await ctx.checkpoint();
    }
    const label = labels[i];
    if (!label) continue;
    const frame = visualFrame(pages[i]);
    const width = font.widthOfTextAtSize(label, size);
    const [vertical, horizontal] = options.position;
    const vx =
      horizontal === 'l' ? margin : horizontal === 'r' ? frame.width - margin - width : (frame.width - width) / 2;
    const vy = vertical === 'b' ? margin - size * 0.25 : frame.height - margin - size * 0.75;
    drawVisualText(pages[i], frame, label, vx, vy, { font, size, color: [0.07, 0.07, 0.07] });
  }
  ctx.progress(0.9, 'Writing the PDF');
  return savePdf(doc);
}

// ---------------------------------------------------------------------------
// Watermark

export type WatermarkPosition = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';

export type WatermarkOptions = {
  kind: 'text' | 'image';
  text: string;
  /** Font size in points for text watermarks. */
  fontSize: number;
  color: string;
  image?: { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' };
  /** Image width as a share of the page width, 0..1. */
  imageScale: number;
  opacity: number;
  /** Visual angle, counter-clockwise degrees. */
  angle: number;
  position: WatermarkPosition;
  tiled: boolean;
  /** Zero-based page indexes to stamp. */
  pages: number[];
};

/** Where watermark copies go on a page, in visual points (centers). */
export function watermarkCenters(
  frameWidth: number,
  frameHeight: number,
  itemWidth: number,
  itemHeight: number,
  options: Pick<WatermarkOptions, 'position' | 'tiled' | 'angle'>
): { x: number; y: number }[] {
  if (options.tiled) {
    // Bounding box of the turned item, plus breathing room.
    const rad = (Math.abs(options.angle) * Math.PI) / 180;
    const bw = Math.abs(itemWidth * Math.cos(rad)) + Math.abs(itemHeight * Math.sin(rad));
    const bh = Math.abs(itemWidth * Math.sin(rad)) + Math.abs(itemHeight * Math.cos(rad));
    const stepX = bw + Math.max(36, bw * 0.35);
    const stepY = bh + Math.max(48, bh * 0.9);
    const centers: { x: number; y: number }[] = [];
    let row = 0;
    for (let y = stepY / 2; y < frameHeight + stepY / 2; y += stepY, row++) {
      const offset = row % 2 ? stepX / 2 : 0;
      for (let x = stepX / 2 - offset; x < frameWidth + stepX / 2; x += stepX) {
        centers.push({ x, y });
      }
    }
    return centers;
  }
  const margin = 36;
  const rad = (Math.abs(options.angle) * Math.PI) / 180;
  const bw = Math.abs(itemWidth * Math.cos(rad)) + Math.abs(itemHeight * Math.sin(rad));
  const bh = Math.abs(itemWidth * Math.sin(rad)) + Math.abs(itemHeight * Math.cos(rad));
  const [v, h] = options.position;
  const x = h === 'l' ? margin + bw / 2 : h === 'r' ? frameWidth - margin - bw / 2 : frameWidth / 2;
  const y = v === 'b' ? margin + bh / 2 : v === 't' ? frameHeight - margin - bh / 2 : frameHeight / 2;
  return [{ x, y }];
}

export async function addWatermark(
  bytes: Uint8Array,
  password: string | undefined,
  options: WatermarkOptions,
  ctx: JobContext = silentContext
): Promise<Uint8Array> {
  const doc = await openPdf(bytes, password);
  const pages = doc.getPages();
  const targets = options.pages.filter((i) => i >= 0 && i < pages.length);
  if (targets.length === 0) throw new Error('Choose at least one page to watermark.');

  let font: PDFFont | null = null;
  let image: PDFImage | null = null;
  if (options.kind === 'text') {
    if (!options.text.trim()) throw new Error('Type the watermark text.');
    font = await doc.embedFont(StandardFonts.HelveticaBold);
  } else {
    if (!options.image) throw new Error('Choose an image for the watermark.');
    image =
      options.image.mime === 'image/png'
        ? await doc.embedPng(options.image.bytes)
        : await doc.embedJpg(options.image.bytes);
  }
  const color = hexToRgb(options.color);

  for (let n = 0; n < targets.length; n++) {
    if (n % 10 === 0) {
      ctx.progress(n / targets.length, `Page ${n + 1} of ${targets.length}`);
      await ctx.checkpoint();
    }
    const page = pages[targets[n]];
    const frame = visualFrame(page);
    let itemW: number;
    let itemH: number;
    if (font) {
      itemW = font.widthOfTextAtSize(options.text, options.fontSize);
      itemH = font.heightAtSize(options.fontSize, { descender: false });
    } else {
      itemW = frame.width * options.imageScale;
      itemH = itemW * (image!.height / image!.width);
    }
    for (const c of watermarkCenters(frame.width, frame.height, itemW, itemH, options)) {
      // Start point so the item's center lands on c after turning.
      const offset = rotateVector(-itemW / 2, -itemH / 2, options.angle);
      const vx = c.x + offset.x;
      const vy = c.y + offset.y;
      if (font) {
        drawVisualText(page, frame, options.text, vx, vy, {
          font,
          size: options.fontSize,
          color,
          opacity: options.opacity,
          angle: options.angle
        });
      } else {
        const p = toUserSpace(frame, vx, vy);
        page.drawImage(image!, {
          x: p.x,
          y: p.y,
          width: itemW,
          height: itemH,
          opacity: options.opacity,
          rotate: drawRotation(frame, options.angle)
        });
      }
    }
  }
  ctx.progress(0.9, 'Writing the PDF');
  return savePdf(doc);
}

// ---------------------------------------------------------------------------
// Signatures, initials, and dates

/** A signature as vector outlines (drawn or typed) or as an image. */
export type SignatureAsset =
  | {
      kind: 'path';
      /** SVG path data, y pointing down, in a box of `width` × `height`. */
      d: string;
      width: number;
      height: number;
      color: string;
    }
  | {
      kind: 'image';
      bytes: Uint8Array;
      mime: 'image/png' | 'image/jpeg';
      width: number;
      height: number;
    };

export type Placement = {
  pageIndex: number;
  /** Box in visual coordinates as fractions of the page, origin top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
} & (
  | { kind: 'asset'; asset: SignatureAsset }
  | { kind: 'text'; text: string; color: string }
);

export async function applyPlacements(
  bytes: Uint8Array,
  password: string | undefined,
  placements: Placement[],
  ctx: JobContext = silentContext
): Promise<Uint8Array> {
  const doc = await openPdf(bytes, password);
  const pages = doc.getPages();
  const images = new Map<SignatureAsset, PDFImage>();
  let font: PDFFont | null = null;

  for (let i = 0; i < placements.length; i++) {
    ctx.progress(i / placements.length, `Placing ${i + 1} of ${placements.length}`);
    await ctx.checkpoint();
    const p = placements[i];
    const page = pages[p.pageIndex];
    if (!page) continue;
    const frame = visualFrame(page);
    const left = p.x * frame.width;
    const top = frame.height - p.y * frame.height;
    const boxW = p.width * frame.width;
    const boxH = p.height * frame.height;

    if (p.kind === 'text') {
      font ??= await doc.embedFont(StandardFonts.Helvetica);
      // Fit the text to the box height, and shrink to fit its width.
      let size = boxH * 0.72;
      const w = font.widthOfTextAtSize(p.text, size);
      if (w > boxW) size *= boxW / w;
      const baseline = top - boxH / 2 - size * 0.35;
      drawVisualText(page, frame, p.text, left, baseline, { font, size, color: hexToRgb(p.color) });
      continue;
    }

    const asset = p.asset;
    if (asset.kind === 'path') {
      const scale = Math.min(boxW / asset.width, boxH / asset.height);
      const dx = (boxW - asset.width * scale) / 2;
      const dy = (boxH - asset.height * scale) / 2;
      const origin = toUserSpace(frame, left + dx, top - dy);
      page.drawSvgPath(asset.d, {
        x: origin.x,
        y: origin.y,
        scale,
        color: rgb(...hexToRgb(asset.color)),
        rotate: drawRotation(frame)
      });
    } else {
      let image = images.get(asset);
      if (!image) {
        image = asset.mime === 'image/png' ? await doc.embedPng(asset.bytes) : await doc.embedJpg(asset.bytes);
        images.set(asset, image);
      }
      const scale = Math.min(boxW / image.width, boxH / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      const origin = toUserSpace(frame, left + (boxW - w) / 2, top - boxH + (boxH - h) / 2);
      page.drawImage(image, { x: origin.x, y: origin.y, width: w, height: h, rotate: drawRotation(frame) });
    }
  }
  ctx.progress(0.9, 'Writing the PDF');
  return savePdf(doc);
}

