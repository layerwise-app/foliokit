import { describe, expect, it } from 'vitest';
import { findFreeSpot, placeStamp, type InkGrid } from '../../src/tools/sign/free-space';

/** A page with text from 10% to 70% of its height, blank below. */
function textPage(): InkGrid {
  const cols = 60;
  const rows = 78;
  const ink = new Float32Array(cols * rows);
  for (let r = Math.round(rows * 0.1); r < Math.round(rows * 0.7); r++) for (let c = 6; c < 54; c++) ink[r * cols + c] = 0.35;
  return { cols, rows, ink };
}

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('placing stamps in free space', () => {
  it('avoids the text and each earlier stamp', () => {
    const grid = textPage();
    const sizes = [
      { w: 0.3, h: 0.06 },
      { w: 0.11, h: 0.05 },
      { w: 0.22, h: 0.023 }
    ];
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    for (const size of sizes) {
      const spot = findFreeSpot(size, { grid, taken, view: { top: 0, bottom: 1 } });
      const rect = { ...spot, ...size };
      expect(rect.y).toBeGreaterThanOrEqual(0.7);
      expect(rect.y + rect.h).toBeLessThanOrEqual(1);
      for (const t of taken) expect(overlaps(rect, t)).toBe(false);
      taken.push(rect);
    }
  });

  it('stays in the part of the page on screen when there is room', () => {
    const spot = findFreeSpot({ w: 0.3, h: 0.06 }, { grid: null, taken: [], view: { top: 0.2, bottom: 0.5 } });
    expect(spot.y).toBeGreaterThanOrEqual(0.2);
    expect(spot.y + 0.06).toBeLessThanOrEqual(0.5);
  });

  it('prefers a blank area off screen to text on screen', () => {
    // Text covers 10–70%; the view shows 20–50%, all text.
    const grid = textPage();
    const spot = findFreeSpot({ w: 0.3, h: 0.06 }, { grid, taken: [], view: { top: 0.2, bottom: 0.5 } });
    expect(spot.y).toBeGreaterThanOrEqual(0.7);
  });

  it('keeps placing stamps off the text until no blank area fits', () => {
    const grid = textPage();
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    const sizes = [
      { w: 0.3, h: 0.06 },
      { w: 0.11, h: 0.05 },
      { w: 0.22, h: 0.023 },
      { w: 0.3, h: 0.06 },
      { w: 0.22, h: 0.023 }
    ];
    for (const size of sizes) {
      const spot = findFreeSpot(size, { grid, taken, view: { top: 0.1, bottom: 0.6 } });
      const rect = { ...spot, ...size };
      // The text block is columns 6–54 of 60, rows 10%–70%.
      expect(overlaps(rect, { x: 0.1, y: 0.1, w: 0.8, h: 0.6 })).toBe(false);
      for (const t of taken) expect(overlaps(rect, t)).toBe(false);
      taken.push(rect);
    }
  });

  it('shrinks a stamp to fit a blank area before covering text', () => {
    // Full page of text except a band at the bottom too short for the full stamp.
    const cols = 60;
    const rows = 78;
    const ink = new Float32Array(cols * rows);
    for (let r = 0; r < rows - 7; r++) for (let c = 0; c < cols; c++) ink[r * cols + c] = 0.3;
    const rect = placeStamp({ w: 0.3, h: 0.06 }, { grid: { cols, rows, ink }, taken: [], view: { top: 0, bottom: 0.5 } });
    expect(rect.h).toBeLessThan(0.06);
    expect(rect.y).toBeGreaterThanOrEqual((rows - 7) / rows);
  });
});
