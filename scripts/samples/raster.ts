/**
 * A tiny anti-aliased rasterizer for the sample generator: fills paths
 * (lines, quadratic and cubic curves) into a grayscale or RGB buffer. It is
 * only used at build time to draw the "scanned" handout pages.
 */
import { zlibSync } from 'fflate';

export type Point = [number, number];

export class Raster {
  width: number;
  height: number;
  /** RGB, 3 bytes per pixel. */
  data: Uint8Array;

  constructor(width: number, height: number, fill: [number, number, number] = [255, 255, 255]) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      this.data[i * 3] = fill[0];
      this.data[i * 3 + 1] = fill[1];
      this.data[i * 3 + 2] = fill[2];
    }
  }

  blend(x: number, y: number, color: [number, number, number], alpha: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || alpha <= 0) return;
    const i = (y * this.width + x) * 3;
    const a = Math.min(1, alpha);
    this.data[i] = this.data[i] + (color[0] - this.data[i]) * a;
    this.data[i + 1] = this.data[i + 1] + (color[1] - this.data[i + 1]) * a;
    this.data[i + 2] = this.data[i + 2] + (color[2] - this.data[i + 2]) * a;
  }

  /** Fills closed polygons with the non-zero rule, 4× vertical supersampling. */
  fillPolygons(polys: Point[][], color: [number, number, number], opacity = 1) {
    const edges: { x0: number; y0: number; x1: number; y1: number; dir: number }[] = [];
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        minX = Math.min(minX, a[0]);
        maxX = Math.max(maxX, a[0]);
        if (a[1] === b[1]) continue;
        const dir = a[1] < b[1] ? 1 : -1;
        const [p, q] = dir === 1 ? [a, b] : [b, a];
        edges.push({ x0: p[0], y0: p[1], x1: q[0], y1: q[1], dir });
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, q[1]);
      }
    }
    if (!edges.length) return;
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY));
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(this.width - 1, Math.ceil(maxX));
    const rowWidth = x1 - x0 + 2;
    if (rowWidth <= 0) return;
    const coverage = new Float32Array(rowWidth);
    const SUB = 4;
    const xs: { x: number; dir: number }[] = [];

    for (let y = y0; y <= y1; y++) {
      coverage.fill(0);
      for (let s = 0; s < SUB; s++) {
        const sy = y + (s + 0.5) / SUB;
        xs.length = 0;
        for (const e of edges) {
          if (sy < e.y0 || sy >= e.y1) continue;
          const t = (sy - e.y0) / (e.y1 - e.y0);
          xs.push({ x: e.x0 + (e.x1 - e.x0) * t, dir: e.dir });
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a.x - b.x);
        let winding = 0;
        for (let k = 0; k < xs.length - 1; k++) {
          winding += xs[k].dir;
          if (winding === 0) continue;
          const left = Math.max(x0, xs[k].x) - x0;
          const right = Math.min(x1 + 1, xs[k + 1].x) - x0;
          if (right <= left) continue;
          const li = Math.floor(left);
          const ri = Math.floor(right);
          if (li === ri) {
            coverage[li] += (right - left) / SUB;
          } else {
            coverage[li] += (li + 1 - left) / SUB;
            for (let i = li + 1; i < ri; i++) coverage[i] += 1 / SUB;
            if (ri < rowWidth) coverage[ri] += (right - ri) / SUB;
          }
        }
      }
      for (let i = 0; i < rowWidth; i++) {
        if (coverage[i] > 0.002) this.blend(x0 + i, y, color, Math.min(1, coverage[i]) * opacity);
      }
    }
  }

  toGray(): Uint8Array {
    const out = new Uint8Array(this.width * this.height);
    for (let i = 0; i < out.length; i++) {
      out[i] = Math.round(this.data[i * 3] * 0.299 + this.data[i * 3 + 1] * 0.587 + this.data[i * 3 + 2] * 0.114);
    }
    return out;
  }
}

/** Turns path commands (from opentype.js or our own) into polygons. */
export type PathCommand =
  | { type: 'M'; x: number; y: number }
  | { type: 'L'; x: number; y: number }
  | { type: 'Q'; x1: number; y1: number; x: number; y: number }
  | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: 'Z' };

export function flatten(commands: PathCommand[], steps = 8): Point[][] {
  const polys: Point[][] = [];
  let current: Point[] = [];
  let cx = 0;
  let cy = 0;
  for (const c of commands) {
    if (c.type === 'M') {
      if (current.length > 2) polys.push(current);
      current = [[c.x, c.y]];
      cx = c.x;
      cy = c.y;
    } else if (c.type === 'L') {
      current.push([c.x, c.y]);
      cx = c.x;
      cy = c.y;
    } else if (c.type === 'Q') {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        current.push([mt * mt * cx + 2 * mt * t * c.x1 + t * t * c.x, mt * mt * cy + 2 * mt * t * c.y1 + t * t * c.y]);
      }
      cx = c.x;
      cy = c.y;
    } else if (c.type === 'C') {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        current.push([
          mt * mt * mt * cx + 3 * mt * mt * t * c.x1 + 3 * mt * t * t * c.x2 + t * t * t * c.x,
          mt * mt * mt * cy + 3 * mt * mt * t * c.y1 + 3 * mt * t * t * c.y2 + t * t * t * c.y
        ]);
      }
      cx = c.x;
      cy = c.y;
    } else if (c.type === 'Z') {
      if (current.length > 2) polys.push(current);
      current = [];
    }
  }
  if (current.length > 2) polys.push(current);
  return polys;
}

/** A thick polyline as a polygon strip (for pen-drawn lines). */
export function strokePolyline(points: Point[], width: number): Point[][] {
  const polys: Point[][] = [];
  const r = width / 2;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * r;
    const ny = (dx / len) * r;
    polys.push([
      [ax + nx, ay + ny],
      [bx + nx, by + ny],
      [bx - nx, by - ny],
      [ax - nx, ay - ny]
    ]);
  }
  for (const p of points) polys.push(circle(p[0], p[1], r, 10));
  // Same winding for every piece, so overlaps add up instead of cancelling.
  return polys.map((poly) => (signedArea(poly) < 0 ? [...poly].reverse() : poly));
}

function signedArea(poly: Point[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

export function circle(cx: number, cy: number, r: number, steps = 48): Point[] {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as Point;
  });
}

/** Deterministic pseudo-random numbers, so samples are identical each build. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Makes a clean page look scanned: turns it slightly, adds paper tone,
 * uneven lighting, grain, and a gray scanner-lid edge.
 */
export function scanLook(src: Raster, angleDeg: number, seed: number): Raster {
  const random = rng(seed);
  const out = new Raster(src.width, src.height, [92, 92, 90]);
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = src.width / 2;
  const cy = src.height / 2;
  const shiftX = (random() - 0.5) * 14;
  const shiftY = (random() - 0.5) * 10;
  const scale = 0.985;
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      // Inverse map: which source pixel lands here?
      const dx = (x - cx - shiftX) / scale;
      const dy = (y - cy - shiftY) / scale;
      const sx = dx * cos + dy * sin + cx;
      const sy = -dx * sin + dy * cos + cy;
      const i = (y * out.width + x) * 3;
      let r: number;
      let g: number;
      let b: number;
      if (sx < 0 || sy < 0 || sx >= src.width - 1 || sy >= src.height - 1) {
        const shade = 70 + random() * 30;
        r = shade;
        g = shade;
        b = shade - 2;
      } else {
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        const p = (xx: number, yy: number, c: number) => src.data[(yy * src.width + xx) * 3 + c];
        const sample = (c: number) =>
          p(x0, y0, c) * (1 - fx) * (1 - fy) + p(x0 + 1, y0, c) * fx * (1 - fy) + p(x0, y0 + 1, c) * (1 - fx) * fy + p(x0 + 1, y0 + 1, c) * fx * fy;
        // Warm paper, darker toward one edge, with grain.
        const light = 0.93 + 0.06 * (1 - Math.abs(x / out.width - 0.42)) - 0.05 * (y / out.height) ** 3;
        const grain = (random() - 0.5) * 22;
        r = sample(0) * light * 0.985 + grain;
        g = sample(1) * light * 0.975 + grain;
        b = sample(2) * light * 0.94 + grain;
      }
      out.data[i] = Math.max(0, Math.min(255, r));
      out.data[i + 1] = Math.max(0, Math.min(255, g));
      out.data[i + 2] = Math.max(0, Math.min(255, b));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// PNG encoding (RGBA), for the transparent sketch sample.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function encodePng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlibSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array())
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const png = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    png.set(p, o);
    o += p.length;
  }
  return png;
}
