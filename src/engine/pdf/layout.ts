/** Layout math shared by the engine and the on-screen previews. No pdf-lib here. */
import { parsePageSelection } from './ranges';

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

export type PageSizeOption = 'a4' | 'letter' | 'fit';
export type OrientationOption = 'portrait' | 'landscape' | 'auto';
export type MarginOption = 'none' | 'small' | 'large';

export type ImagesToPdfOptions = {
  pageSize: PageSizeOption;
  orientation: OrientationOption;
  margin: MarginOption;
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
