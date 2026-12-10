import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inject } from 'vitest';
import jpeg from 'jpeg-js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { ImageCodec, RasterInput } from '../../src/engine/pdf/compress';

export function sample(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(inject('samplesDir'), name)));
}

export const LEASE = 'lease-14-larkspur-lane.pdf';
export const INVOICES = 'marlow-print-studio-invoices.pdf';
export const HANDOUT = 'tide-pools-class-handout.pdf';
export const APPLICATION = 'rental-application.pdf';

/** A JPEG codec for Node, standing in for the browser's in tests. */
export const nodeCodec: ImageCodec = {
  async toJpeg(input: RasterInput, width: number, height: number, quality: number) {
    let rgb: Uint8Array;
    let w = input.width;
    let h = input.height;
    if (input.kind === 'jpeg') {
      const decoded = jpeg.decode(input.bytes, { useTArray: true, formatAsRGBA: true });
      w = decoded.width;
      h = decoded.height;
      rgb = new Uint8Array(w * h * 3);
      for (let i = 0; i < w * h; i++) {
        rgb[i * 3] = decoded.data[i * 4];
        rgb[i * 3 + 1] = decoded.data[i * 4 + 1];
        rgb[i * 3 + 2] = decoded.data[i * 4 + 2];
      }
    } else if (input.components === 1) {
      rgb = new Uint8Array(w * h * 3);
      for (let i = 0; i < w * h; i++) rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = input.data[i];
    } else {
      rgb = input.data;
    }
    // Box-filter downscale.
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const sy0 = Math.floor((y * h) / height);
      const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * h) / height));
      for (let x = 0; x < width; x++) {
        const sx0 = Math.floor((x * w) / width);
        const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * w) / width));
        let r = 0, g = 0, b = 0, n = 0;
        for (let sy = sy0; sy < sy1; sy++) {
          for (let sx = sx0; sx < sx1; sx++) {
            const i = (sy * w + sx) * 3;
            r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2]; n++;
          }
        }
        const o = (y * width + x) * 4;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return new Uint8Array(jpeg.encode({ data: out, width, height }, Math.round(quality * 100)).data);
  }
};

export type ReadPage = {
  rotate: number;
  width: number;
  height: number;
  text: string;
  /** Text runs with positions in the displayed page (origin top-left). */
  items: { str: string; x: number; y: number }[];
};

/** Opens bytes with pdf.js (as a viewer would) and reads every page. */
export async function readWithPdfjs(bytes: Uint8Array, password?: string) {
  const task = pdfjs.getDocument({ data: bytes.slice(), password, useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages: ReadPage[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items
      .filter((it): it is typeof it & { str: string; transform: number[] } => 'str' in it)
      .map((it) => {
        const [x, y] = viewport.convertToViewportPoint(it.transform[4], it.transform[5]);
        return { str: it.str, x, y };
      });
    pages.push({
      rotate: page.rotate,
      width: viewport.width,
      height: viewport.height,
      text: items.map((i) => i.str).join(' '),
      items
    });
  }
  const outline = await doc.getOutline();
  const fields: Record<string, unknown> = {};
  for (let i = 1; i <= doc.numPages; i++) {
    const annotations = await (await doc.getPage(i)).getAnnotations();
    for (const a of annotations) if (a.fieldName) fields[a.fieldName] = a.fieldValue;
  }
  await task.destroy();
  return { numPages: doc.numPages, pages, outline: outline ?? [], fields };
}
