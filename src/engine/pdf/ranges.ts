/** Page ranges and split plans. Pure: shared by the engine and the previews. */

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

export type SplitMode =
  | { mode: 'ranges'; ranges: string }
  | { mode: 'every'; every: number }
  | { mode: 'each' };

export type SplitPart = { pages: number[]; label: string };

function rangeLabel(pages: number[]): string {
  const first = pages[0] + 1;
  const last = pages[pages.length - 1] + 1;
  return first === last ? `page ${first}` : `pages ${first}-${last}`;
}

/** Works out the files a split will make. Page indexes are zero-based. */
export function planSplit(
  split: SplitMode,
  pageCount: number
): { parts: SplitPart[]; error?: string } {
  let groups: number[][] = [];
  if (split.mode === 'ranges') {
    const parsed = parseRanges(split.ranges, pageCount);
    if (parsed.error) return { parts: [], error: parsed.error };
    groups = parsed.ranges;
  } else if (split.mode === 'every') {
    const n = Math.floor(split.every);
    if (!Number.isFinite(n) || n < 1) return { parts: [], error: 'Split every 1 page or more.' };
    for (let i = 0; i < pageCount; i += n) {
      groups.push(Array.from({ length: Math.min(n, pageCount - i) }, (_, k) => i + k));
    }
  } else {
    groups = Array.from({ length: pageCount }, (_, i) => [i]);
  }
  return { parts: groups.map((pages) => ({ pages, label: rangeLabel(pages) })) };
}
