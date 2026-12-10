import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, degrees, type PDFPage } from '@cantoo/pdf-lib';
import { silentContext, type JobContext } from './context';
import { normalizeRotation } from './geometry';
import { baseName, openPdf, savePdf } from './load';
import { readOutline, remapOutline, writeOutline, type OutlineItem } from './outline';
import { removeUnreachable } from './cleanup';

const N = (name: string) => PDFName.of(name);

export type SourceInput = {
  name: string;
  bytes: Uint8Array;
  /** Kept in memory only, for encrypted files. */
  password?: string;
};

export type PageSpec =
  | {
      kind: 'page';
      /** Index into the sources array. */
      source: number;
      /** Zero-based page index in that source. */
      index: number;
      /** Extra clockwise rotation in degrees (multiple of 90). */
      rotate: number;
    }
  | {
      kind: 'blank';
      width: number;
      height: number;
      rotate?: number;
    };

export type AssembleOptions = {
  /** Keep bookmarks, adding one top-level bookmark per file when merging. */
  bookmarks?: boolean;
  /** Title for the new document's metadata. */
  title?: string;
};

export function setProducer(doc: PDFDocument) {
  doc.setProducer('Foliokit');
  doc.setCreator('Foliokit');
}

/**
 * Builds a PDF from pages of one or more sources in the given order, with
 * rotations, deletions (pages left out), and blank pages applied at once.
 *
 * A job using a single source edits that document in place, which keeps its
 * form fields, bookmarks, and metadata. Several sources are copied into a
 * new document and their bookmarks are merged.
 */
export async function assemble(
  sources: SourceInput[],
  pages: PageSpec[],
  options: AssembleOptions = {},
  ctx: JobContext = silentContext
): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error('There are no pages to save.');
  const used = new Set(pages.flatMap((p) => (p.kind === 'page' ? [p.source] : [])));
  if (used.size <= 1 && sources.length <= 1) {
    return assembleInPlace(sources[0], pages, ctx);
  }
  return assembleByCopy(sources, pages, options, ctx);
}

async function assembleInPlace(
  source: SourceInput,
  pages: PageSpec[],
  ctx: JobContext
): Promise<Uint8Array> {
  ctx.progress(0.05, 'Reading the file');
  const doc = await openPdf(source.bytes, source.password);
  await ctx.checkpoint();
  const context = doc.context;
  const original = doc.getPages();
  const outline = readOutline(doc);
  const oldRoot = doc.catalog.get(N('Pages'));

  // Pages can inherit their size, resources, and rotation from the page
  // tree. Copy those onto each page, since the tree is about to be rebuilt.
  for (const page of original) {
    for (const key of ['MediaBox', 'CropBox', 'Resources', 'Rotate']) {
      const value = page.node.getInheritableAttribute(N(key));
      if (value && !page.node.has(N(key))) page.node.set(N(key), value);
    }
  }

  const order: PDFPage[] = [];
  const seen = new Set<number>();
  let step = 0;
  for (const spec of pages) {
    let page: PDFPage;
    if (spec.kind === 'page') {
      page = original[spec.index];
      if (!page) throw new Error(`Page ${spec.index + 1} doesn’t exist.`);
      if (seen.has(spec.index)) [page] = await doc.copyPages(doc, [spec.index]);
      seen.add(spec.index);
      const base = normalizeRotation(page.getRotation().angle);
      page.setRotation(degrees(normalizeRotation(base + spec.rotate)));
    } else {
      // A fresh page; it joins the rebuilt tree below.
      page = doc.addPage([spec.width, spec.height]);
      page.node.set(N('Resources'), context.obj({}));
      if (spec.rotate) page.setRotation(degrees(normalizeRotation(spec.rotate)));
    }
    order.push(page);
    if (++step % 25 === 0) {
      ctx.progress(0.1 + (0.5 * step) / pages.length, `Page ${step} of ${pages.length}`);
      await ctx.checkpoint();
    }
  }

  // One flat page tree in the new order.
  const rootRef = context.nextRef();
  for (const page of order) page.node.set(N('Parent'), rootRef);
  context.assign(
    rootRef,
    context.obj({ Type: 'Pages', Kids: order.map((p) => p.ref), Count: order.length })
  );
  doc.catalog.set(N('Pages'), rootRef);
  // pdf-lib caches the page list; it must see the new tree.
  (doc as unknown as { pageCache: { invalidate(): void } }).pageCache.invalidate();
  // Drop the old tree's branch nodes.
  const dropBranches = (ref: unknown, depth = 0) => {
    if (!(ref instanceof PDFRef) || depth > 64) return;
    const node = context.lookup(ref);
    if (!(node instanceof PDFDict) || node.lookup(N('Type')) !== N('Pages')) return;
    const kids = node.lookup(N('Kids'));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) dropBranches(kids.get(i), depth + 1);
    context.delete(ref);
  };
  dropBranches(oldRoot);

  if (outline.length > 0 && seen.size < original.length) {
    const kept = new Set(order.map((p) => p.ref.toString()));
    writeOutline(doc, remapOutline(outline, (ref) => (kept.has(ref.toString()) ? ref : null)));
  }
  // Deleted pages (and anything only they used) leave the file.
  removeUnreachable(doc);

  ctx.progress(0.75, 'Writing the PDF');
  await ctx.checkpoint();
  return savePdf(doc);
}

async function assembleByCopy(
  sources: SourceInput[],
  pages: PageSpec[],
  options: AssembleOptions,
  ctx: JobContext
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  setProducer(out);
  if (options.title) out.setTitle(options.title);

  // Copy each source's pages once, in one pass per source.
  const copied = new Map<string, PDFPage>();
  const pageRefMaps: Map<string, PDFRef>[] = [];
  const outlines: OutlineItem[][] = [];
  const usedSources = [...new Set(pages.flatMap((p) => (p.kind === 'page' ? [p.source] : [])))];

  for (let n = 0; n < usedSources.length; n++) {
    const s = usedSources[n];
    ctx.progress((0.6 * n) / usedSources.length, `Reading ${sources[s].name}`);
    await ctx.checkpoint();
    const doc = await openPdf(sources[s].bytes, sources[s].password);
    const indexes = [...new Set(pages.flatMap((p) => (p.kind === 'page' && p.source === s ? [p.index] : [])))];
    for (const i of indexes) {
      if (i < 0 || i >= doc.getPageCount()) throw new Error(`Page ${i + 1} doesn’t exist in ${sources[s].name}.`);
    }
    const copies = await out.copyPages(doc, indexes);
    const refMap = new Map<string, PDFRef>();
    indexes.forEach((i, k) => {
      copied.set(`${s}:${i}`, copies[k]);
      refMap.set(doc.getPage(i).ref.toString(), copies[k].ref);
    });
    pageRefMaps[s] = refMap;
    if (options.bookmarks) outlines[s] = readOutline(doc);
  }

  ctx.progress(0.65, 'Arranging pages');
  const usedCopies = new Set<string>();
  let step = 0;
  for (const spec of pages) {
    if (spec.kind === 'page') {
      const key = `${spec.source}:${spec.index}`;
      let page = copied.get(key)!;
      if (usedCopies.has(key)) {
        // The same page twice: copy it again so each is its own object.
        [page] = await out.copyPages(out, [out.getPages().indexOf(page)]);
      }
      usedCopies.add(key);
      out.addPage(page);
      page.setRotation(degrees(normalizeRotation(page.getRotation().angle + spec.rotate)));
    } else {
      const blank = out.addPage([spec.width, spec.height]);
      if (spec.rotate) blank.setRotation(degrees(normalizeRotation(spec.rotate)));
    }
    if (++step % 50 === 0) await ctx.checkpoint();
  }

  if (options.bookmarks) {
    const order = new Map(out.getPages().map((p, i) => [p.ref.toString(), i]));
    const top: OutlineItem[] = [];
    for (const s of usedSources) {
      const refMap = pageRefMaps[s];
      const children = remapOutline(outlines[s] ?? [], (ref) => refMap.get(ref.toString()) ?? null);
      const firstPage = [...refMap.values()].sort(
        (a, b) => (order.get(a.toString()) ?? 0) - (order.get(b.toString()) ?? 0)
      )[0];
      top.push({ title: baseName(sources[s].name), page: firstPage ?? null, children });
    }
    // Top-level entries follow the order the files first appear in.
    top.sort(
      (a, b) =>
        (order.get(a.page?.toString() ?? '') ?? 0) - (order.get(b.page?.toString() ?? '') ?? 0)
    );
    writeOutline(out, top);
  }

  ctx.progress(0.8, 'Writing the PDF');
  await ctx.checkpoint();
  return savePdf(out);
}
