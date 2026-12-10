/**
 * Finds a spot for a new signature, initials, or date stamp: clear of the
 * page's text and of stamps already placed, near the middle of the part of the
 * page that's on screen. Positions are fractions of the page, from the top left.
 */

export type InkGrid = { cols: number; rows: number; /** Ink share per cell, 0..1, row by row. */ ink: Float32Array };
export type Rect = { x: number; y: number; w: number; h: number };

/** Reads a rendered page image into a coarse grid of how much ink each cell holds. */
export async function inkGrid(url: string, cols = 60): Promise<InkGrid | null> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const rows = Math.max(1, Math.round((cols * img.naturalHeight) / img.naturalWidth));
  // Read at full resolution: small grey text gets too faint to see when scaled down.
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const ink = new Float32Array(cols * rows);
  const perCell = (canvas.width / cols) * (canvas.height / rows);
  for (let py = 0; py < canvas.height; py++) {
    const row = Math.min(rows - 1, Math.floor((py * rows) / canvas.height));
    for (let px = 0; px < canvas.width; px++) {
      const i = (py * canvas.width + px) * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < 220) ink[row * cols + Math.min(cols - 1, Math.floor((px * cols) / canvas.width))] += 1 / perCell;
    }
  }
  return { cols, rows, ink };
}

/** Share of the cells under `r` that hold any ink. */
function inkIn(grid: InkGrid, r: Rect): number {
  const c0 = Math.max(0, Math.floor(r.x * grid.cols));
  const c1 = Math.min(grid.cols, Math.ceil((r.x + r.w) * grid.cols));
  const r0 = Math.max(0, Math.floor(r.y * grid.rows));
  const r1 = Math.min(grid.rows, Math.ceil((r.y + r.h) * grid.rows));
  let sum = 0;
  let n = 0;
  for (let row = r0; row < r1; row++) {
    for (let col = c0; col < c1; col++) {
      // Any ink counts: a thin rule or one line of small text matters as much as a paragraph.
      if (grid.ink[row * grid.cols + col] > 0.015) sum++;
      n++;
    }
  }
  return n ? sum / n : 0;
}

function overlap(a: Rect, b: Rect, pad: number): number {
  const w = Math.min(a.x + a.w, b.x + b.w + pad) - Math.max(a.x, b.x - pad);
  const h = Math.min(a.y + a.h, b.y + b.h + pad) - Math.max(a.y, b.y - pad);
  return w > 0 && h > 0 ? (w * h) / (a.w * a.h) : 0;
}

/**
 * The best top-left corner for a `w` × `h` stamp. `view` is the vertical range
 * of the page on screen (0..1); `taken` are stamps already on this page.
 *
 * Spots are ranked in tiers, and only within a tier does closeness to the
 * view count:
 *   0. blank, with about 18 pt of clear space around it, away from other stamps
 *   1. blank, with at least about 6 pt of clear space around it
 *   2. blank under the stamp itself, however tight
 *   3. no blank spot fits: the emptiest spot, still not on other stamps
 *   4. the page is full of stamps: the least overlap
 * So a stamp never lands on text while any blank area on the page fits it.
 */
export function findFreeSpot(
  size: { w: number; h: number },
  options: { grid?: InkGrid | null; taken?: Rect[]; view?: { top: number; bottom: number } }
): { x: number; y: number; tier: number } {
  const { w, h } = size;
  const taken = options.taken ?? [];
  const view = options.view ?? { top: 0, bottom: 1 };
  const preferY = (view.top + view.bottom) / 2;
  const mx = Math.min(0.06, Math.max(0, (1 - w) / 2));
  const my = Math.min(0.04, Math.max(0, (1 - h) / 2));
  let best = { x: Math.max(0, 0.5 - w / 2), y: Math.min(1 - h, Math.max(0, preferY - h / 2)) };
  let bestTier = 5;
  let bestCost = Infinity;
  for (let y = my; y <= 1 - my - h + 1e-9; y += 0.005) {
    for (let x = mx; x <= 1 - mx - w + 1e-9; x += 0.01) {
      const r = { x, y, w, h };
      const inkUnder = options.grid ? inkIn(options.grid, r) : 0;
      // About 18 pt of clear space above and below, 15 pt to the sides.
      const roomy = options.grid ? inkIn(options.grid, { x: x - 0.025, y: y - 0.022, w: w + 0.05, h: h + 0.044 }) : 0;
      const clear = options.grid ? inkIn(options.grid, { x: x - 0.012, y: y - 0.008, w: w + 0.024, h: h + 0.016 }) : 0;
      const near = taken.reduce((s, t) => s + overlap(r, t, 0.02), 0);
      const hits = taken.reduce((s, t) => s + overlap(r, t, 0.005), 0);
      const tier = hits > 0 ? 4 : inkUnder > 0 ? 3 : clear > 0 ? 2 : roomy > 0 || near > 0 ? 1 : 0;
      const offView = Math.max(0, view.top - y) + Math.max(0, y + h - view.bottom);
      const distance = Math.abs(y + h / 2 - preferY) + 0.5 * Math.abs(x + w / 2 - 0.5);
      const cost = (tier === 4 ? hits * 100 : tier === 3 ? inkUnder * 100 : 0) + offView * 4 + distance;
      if (tier < bestTier || (tier === bestTier && cost < bestCost)) {
        bestTier = tier;
        bestCost = cost;
        best = { x, y };
      }
    }
  }
  return { ...best, tier: bestTier };
}

/**
 * Places a stamp in blank space with room around it, at full size if it fits,
 * else a little smaller (it can be resized after); then in a tight blank gap;
 * and only when nothing blank fits even then, at full size in the emptiest spot.
 */
export function placeStamp(
  size: { w: number; h: number },
  options: Parameters<typeof findFreeSpot>[1]
): Rect {
  // Clear space at any of the sizes beats a tight gap at full size.
  const tries = [1, 0.8, 0.65].map((scale) => {
    const s = { w: size.w * scale, h: size.h * scale };
    return { ...findFreeSpot(s, options), ...s };
  });
  for (const maxTier of [1, 2]) {
    const fit = tries.find((t) => t.tier <= maxTier);
    if (fit) return { x: fit.x, y: fit.y, w: fit.w, h: fit.h };
  }
  const spot = findFreeSpot(size, options);
  return { x: spot.x, y: spot.y, ...size };
}
