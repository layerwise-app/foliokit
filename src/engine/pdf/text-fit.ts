/**
 * How multi-line form text fits its box. Shared by the PDF engine (which sizes
 * auto-size fields with it) and the Fill form panel (which warns when text
 * won't fit). `measure` gives a string's width in points at a font size.
 */
export type Measure = (text: string, size: number) => number;

/** Largest and smallest sizes for auto-size multi-line fields, in points. */
export const AUTO_SIZE_MAX = 11;
export const AUTO_SIZE_MIN = 6;
export const LINE_HEIGHT = 1.2;
/** Padding inside the field's box, in points, on each side. */
export const FIELD_PADDING = 2;

/** Lines after word wrapping, keeping the typed line breaks. */
export function wrapLines(text: string, width: number, size: number, measure: Measure): number {
  let count = 0;
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = '';
    count++;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next, size) > width) {
        count++;
        line = word;
      } else line = next;
    }
  }
  return Math.max(1, count);
}

export type Fit = { size: number; lines: number; visibleLines: number; fits: boolean };

/**
 * The text size for a box: `fixedSize` when the field sets one, otherwise the
 * largest size from 11 pt down to 6 pt (in half points) at which every line
 * fits. `fits` is false when even that cuts lines off.
 */
export function fitMultiline(text: string, box: { width: number; height: number }, measure: Measure, fixedSize?: number): Fit {
  const width = Math.max(1, box.width - FIELD_PADDING * 2);
  const height = Math.max(1, box.height - FIELD_PADDING * 2);
  let size = fixedSize && fixedSize > 0 ? fixedSize : AUTO_SIZE_MAX;
  let lines = wrapLines(text, width, size, measure);
  if (!(fixedSize && fixedSize > 0)) {
    while (size > AUTO_SIZE_MIN && lines * size * LINE_HEIGHT > height) {
      size -= 0.5;
      lines = wrapLines(text, width, size, measure);
    }
  }
  const visibleLines = Math.max(0, Math.floor(height / (size * LINE_HEIGHT) + 1e-6));
  return { size, lines, visibleLines: Math.min(lines, visibleLines), fits: lines <= visibleLines };
}
