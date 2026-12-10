import { getStroke } from 'perfect-freehand';
import * as opentype from 'opentype.js';
import { config } from '~/foliokit.config';
import type { SignatureAsset } from '~/engine/pdf/stamp';

export type StrokePoint = [number, number, number];
export type Stroke = { points: StrokePoint[]; pen: boolean };

/** perfect-freehand settings for a fine pen with simulated pressure. */
export function strokeOutline(stroke: Stroke, size: number): number[][] {
  return getStroke(stroke.points, {
    size,
    thinning: 0.62,
    smoothing: 0.62,
    streamline: 0.42,
    easing: (t) => Math.sin((t * Math.PI) / 2),
    simulatePressure: !stroke.pen,
    start: { taper: size * 2.2, cap: true },
    end: { taper: size * 3.2, cap: true },
    last: true
  });
}

const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const f = (n: number) => (Math.round(n * 10) / 10).toString();

/** A closed outline as quadratic curves through midpoints (smooth, compact). */
export function outlineToPath(points: number[][], dx = 0, dy = 0): string {
  if (points.length < 3) return '';
  const p = points.map(([x, y]) => [x + dx, y + dy]);
  let d = `M${f(mid(p[0], p[1])[0])} ${f(mid(p[0], p[1])[1])}`;
  for (let i = 1; i < p.length; i++) {
    const c = p[i];
    const m = mid(c, p[(i + 1) % p.length]);
    d += ` Q${f(c[0])} ${f(c[1])} ${f(m[0])} ${f(m[1])}`;
  }
  return `${d} Z`;
}

/** Turns drawn strokes into one vector signature, cropped to its ink. */
export function strokesToAsset(strokes: Stroke[], size: number, color: string): SignatureAsset | null {
  const outlines = strokes.map((s) => strokeOutline(s, size)).filter((o) => o.length > 2);
  if (!outlines.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of outlines)
    for (const [x, y] of o) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  const pad = size;
  const d = outlines.map((o) => outlineToPath(o, pad - minX, pad - minY)).join(' ');
  return { kind: 'path', d, width: Math.ceil(maxX - minX + pad * 2), height: Math.ceil(maxY - minY + pad * 2), color };
}

// ---------------------------------------------------------------------------
// Typed signatures: handwriting fonts as vector outlines.

export type SignatureFont = (typeof config.fonts.signature)[number];
const fonts = new Map<string, Promise<{ font: opentype.Font; face: FontFace } | null>>();

/** Loads the handwriting fonts once (called when the Sign page opens). */
export function preloadSignatureFonts() {
  for (const spec of config.fonts.signature) loadSignatureFont(spec);
}

export function loadSignatureFont(spec: SignatureFont) {
  let entry = fonts.get(spec.id);
  if (!entry) {
    entry = fetch(spec.file)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('font'))))
      .then(async (buffer) => {
        const face = new FontFace(spec.family, buffer.slice(0));
        await face.load();
        document.fonts.add(face);
        return { font: opentype.parse(buffer), face };
      })
      .catch(() => null);
    fonts.set(spec.id, entry);
  }
  return entry;
}

export async function textToAsset(text: string, spec: SignatureFont, color: string): Promise<SignatureAsset | null> {
  const loaded = await loadSignatureFont(spec);
  if (!loaded || !text.trim()) return null;
  const size = 96 * spec.scale;
  const path = loaded.font.getPath(text.trim(), 0, size, size);
  const box = path.getBoundingBox();
  if (!Number.isFinite(box.x1) || box.x2 <= box.x1) return null;
  const pad = 6;
  for (const c of path.commands) {
    const cmd = c as { x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number };
    if (cmd.x !== undefined) cmd.x += pad - box.x1;
    if (cmd.y !== undefined) cmd.y += pad - box.y1;
    if (cmd.x1 !== undefined) cmd.x1 += pad - box.x1;
    if (cmd.y1 !== undefined) cmd.y1 += pad - box.y1;
    if (cmd.x2 !== undefined) cmd.x2 += pad - box.x1;
    if (cmd.y2 !== undefined) cmd.y2 += pad - box.y1;
  }
  return {
    kind: 'path',
    d: path.toPathData(1),
    width: Math.ceil(box.x2 - box.x1 + pad * 2),
    height: Math.ceil(box.y2 - box.y1 + pad * 2),
    color
  };
}

// ---------------------------------------------------------------------------
// Image signatures.

/**
 * Reads a signature photo or scan. Optionally makes paper-white pixels
 * transparent, and caps the size at 2000 px (plenty for print).
 */
export async function imageToAsset(file: Blob, removeWhite: boolean): Promise<SignatureAsset> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  if (removeWhite) {
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      // Fade from opaque ink to clear paper between these levels.
      const alpha = lum > 225 ? 0 : lum < 150 ? 1 : (225 - lum) / 75;
      px[i + 3] = Math.round(px[i + 3] * alpha);
    }
    ctx.putImageData(data, 0, 0);
  }
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/png'));
  return { kind: 'image', bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png', width: w, height: h };
}
