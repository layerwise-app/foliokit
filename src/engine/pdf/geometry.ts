import { degrees, type PDFPage } from '@cantoo/pdf-lib';

export { parsePageSelection, parseRanges } from './ranges';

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
