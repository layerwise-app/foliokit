import { PDFDocument } from '@cantoo/pdf-lib';
import { setProducer, type SourceInput } from './assemble';
import { silentContext, type JobContext, type OutputFile } from './context';
import { parseRanges } from './geometry';
import { baseName, openPdf, savePdf } from './load';
import { readOutline, remapOutline, writeOutline } from './outline';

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

export async function splitPdf(
  source: SourceInput,
  split: SplitMode,
  ctx: JobContext = silentContext
): Promise<OutputFile[]> {
  ctx.progress(0.02, 'Reading the file');
  const doc = await openPdf(source.bytes, source.password);
  const { parts, error } = planSplit(split, doc.getPageCount());
  if (error) throw new Error(error);
  const outline = readOutline(doc);
  const base = baseName(source.name);

  const files: OutputFile[] = [];
  for (let n = 0; n < parts.length; n++) {
    await ctx.checkpoint();
    ctx.progress(0.05 + (0.9 * n) / parts.length, `File ${n + 1} of ${parts.length}`);
    const part = parts[n];
    const out = await PDFDocument.create();
    setProducer(out);
    const copies = await out.copyPages(doc, part.pages);
    const refMap = new Map<string, (typeof copies)[number]['ref']>();
    copies.forEach((page, k) => {
      out.addPage(page);
      refMap.set(doc.getPage(part.pages[k]).ref.toString(), page.ref);
    });
    if (outline.length > 0) {
      writeOutline(out, remapOutline(outline, (ref) => refMap.get(ref.toString()) ?? null));
    }
    files.push({
      name: `${base}-${part.label.replace(' ', '-')}.pdf`,
      mime: 'application/pdf',
      bytes: await savePdf(out)
    });
  }
  return files;
}
