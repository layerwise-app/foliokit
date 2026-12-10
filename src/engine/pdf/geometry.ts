import { degrees, type PDFPage } from '@cantoo/pdf-lib';

/**
 * Pages are drawn in "visual" coordinates: the page as a viewer shows it,
 * after its /Rotate, with the origin at the bottom left. These helpers map
 * visual positions to the page's own user space so stamps land where the
 * visitor placed them, even on rotated or offset pages.
 */
export type VisualFrame = {
  /** Visible width and height, in points, as displayed. */
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  /** Visible box in user space (CropBox, falling back to MediaBox). */
  box: { x: number; y: number; width: number; height: number };
};

export function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const r = (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
  return r as 0 | 90 | 180 | 270;
}

export function visualFrame(page: PDFPage): VisualFrame {
  const box = page.getCropBox();
  const rotation = normalizeRotation(page.getRotation().angle);
  const swap = rotation === 90 || rotation === 270;
  return {
    width: swap ? box.height : box.width,
    height: swap ? box.width : box.height,
    rotation,
    box
  };
}

/** Maps a visual point (origin bottom-left, y up) to user space. */
export function toUserSpace(
  frame: VisualFrame,
  vx: number,
  vy: number
): { x: number; y: number } {
  const { x: x0, y: y0, width: w, height: h } = frame.box;
  switch (frame.rotation) {
    case 0:
      return { x: x0 + vx, y: y0 + vy };
    case 90:
      return { x: x0 + w - vy, y: y0 + vx };
    case 180:
      return { x: x0 + w - vx, y: y0 + h - vy };
    case 270:
      return { x: x0 + vy, y: y0 + h - vx };
  }
}

/**
 * The rotation to give drawn content so it appears upright (plus an extra
 * visual angle, counter-clockwise in degrees).
 */
export function drawRotation(frame: VisualFrame, visualAngle = 0) {
  return degrees(frame.rotation + visualAngle);
}

/** Rotates vector (dx, dy) counter-clockwise by `angle` degrees. */
export function rotateVector(dx: number, dy: number, angle: number) {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

/** Parses "1-3, 5, 8-end" into zero-based page indexes, sorted, unique. */
export function parsePageSelection(
  input: string,
  pageCount: number
): { pages: number[]; error?: string } {
  const result = parseRanges(input, pageCount);
  if (result.error) return { pages: [], error: result.error };
  const set = new Set<number>();
  for (const range of result.ranges) for (const p of range) set.add(p);
  return { pages: [...set].sort((a, b) => a - b) };
}

/**
 * Parses ranges like "1-3, 4, 7-end" (one-based, inclusive) into groups of
 * zero-based page indexes. "end" means the last page; "7-" is "7-end".
 */
export function parseRanges(
  input: string,
  pageCount: number
): { ranges: number[][]; error?: string } {
  const parts = input
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ranges: [], error: 'Type at least one page or range.' };

  const resolve = (token: string): number | null => {
    const t = token.trim().toLowerCase();
    if (t === 'end' || t === 'last') return pageCount;
    if (!/^\d+$/.test(t)) return null;
    return Number(t);
  };

  const ranges: number[][] = [];
  for (const part of parts) {
    const match = part.match(/^([^-–—]+?)?\s*[-–—]\s*([^-–—]+)?$/);
    let start: number | null;
    let end: number | null;
    if (match) {
      start = match[1] ? resolve(match[1]) : 1;
      end = match[2] ? resolve(match[2]) : pageCount;
    } else {
      start = end = resolve(part);
    }
    if (start === null || end === null) {
      return { ranges: [], error: `“${part}” isn’t a page or range.` };
    }
    if (start < 1 || end < 1) {
      return { ranges: [], error: 'Pages start at 1.' };
    }
    if (start > pageCount || end > pageCount) {
      return {
        ranges: [],
        error: `“${part}” goes past the last page (${pageCount}).`
      };
    }
    if (start > end) {
      return { ranges: [], error: `“${part}” runs backwards.` };
    }
    const range: number[] = [];
    for (let p = start; p <= end; p++) range.push(p - 1);
    ranges.push(range);
  }
  return { ranges };
}

/** Maps a user-space point to visual coordinates (origin bottom-left). */
export function toVisual(frame: VisualFrame, x: number, y: number): { vx: number; vy: number } {
  const { x: x0, y: y0, width: w, height: h } = frame.box;
  switch (frame.rotation) {
    case 0:
      return { vx: x - x0, vy: y - y0 };
    case 90:
      return { vx: y - y0, vy: x0 + w - x };
    case 180:
      return { vx: x0 + w - x, vy: y0 + h - y };
    case 270:
      return { vx: y0 + h - y, vy: x - x0 };
  }
}

/**
 * A user-space rectangle as a box in visual fractions of the page, with the
 * origin at the top left (how the screen draws it).
 */
export function rectToVisualBox(
  frame: VisualFrame,
  rect: { x: number; y: number; width: number; height: number }
) {
  const a = toVisual(frame, rect.x, rect.y);
  const b = toVisual(frame, rect.x + rect.width, rect.y + rect.height);
  const left = Math.min(a.vx, b.vx);
  const right = Math.max(a.vx, b.vx);
  const bottom = Math.min(a.vy, b.vy);
  const top = Math.max(a.vy, b.vy);
  return {
    x: left / frame.width,
    y: (frame.height - top) / frame.height,
    width: (right - left) / frame.width,
    height: (top - bottom) / frame.height
  };
}
