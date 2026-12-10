import { PDFDocument } from '@cantoo/pdf-lib';

export { planSplit, type SplitMode, type SplitPart } from './ranges';
import { setProducer, type SourceInput } from './assemble';
import { silentContext, type JobContext, type OutputFile } from './context';
import { planSplit, type SplitMode } from './ranges';
import { baseName, openPdf, savePdf } from './load';
import { readOutline, remapOutline, writeOutline } from './outline';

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
