/**
 * The render worker: pdf.js parses and draws pages here, on an
 * OffscreenCanvas, so the page itself never blocks. pdf.js's own parser runs
 * in this same thread (its "fake worker"), so nothing else is loaded.
 */
import * as pdfjs from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { zipSync } from 'fflate';
import { looksLikePdf } from '../pdf/errors';
import {
  serializeError,
  watchWorkerNetwork,
  type OpenResult,
  type WorkerRequest,
  type WorkerResponse
} from '../protocol';

declare const self: {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  fonts?: unknown;
};
(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfjsWorker;

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(msg, transfer);
watchWorkerNetwork(post);

// ---------------------------------------------------------------------------
// pdf.js factories for a worker: OffscreenCanvas, no SVG filters, and font
// data served from memory (fetched once when the worker starts).

class OffscreenCanvasFactory {
  constructor(_options: unknown) {}
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: false }) };
  }
  reset(target: { canvas: OffscreenCanvas }, width: number, height: number) {
    target.canvas.width = Math.max(1, width);
    target.canvas.height = Math.max(1, height);
  }
  destroy(target: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (target.canvas) target.canvas.width = target.canvas.height = 0;
    target.canvas = null;
    target.context = null;
  }
  getNoAlphaContext(canvas: OffscreenCanvas) {
    return canvas.getContext('2d', { alpha: false });
  }
  _createCanvas(width: number, height: number) {
    return new OffscreenCanvas(width, height);
  }
}

class NoFilterFactory {
  constructor(_options: unknown) {}
  addFilter() { return 'none'; }
  addHCMFilter() { return 'none'; }
  addAlphaFilter() { return 'none'; }
  addLuminosityFilter() { return 'none'; }
  addKnockoutFilter() { return 'none'; }
  addHighlightHCMFilter() { return 'none'; }
  addSelectionHCMFilter() { return 'none'; }
  addSelectionFilter() { return 'none'; }
  createSelectionStyle() { return null; }
  destroy() {}
}

const hasWorkerFonts = typeof (self as unknown as { fonts?: unknown }).fonts !== 'undefined' && typeof FontFace !== 'undefined';
const fontData = new Map<string, Uint8Array>();
// Symbol and ZapfDingbats always need data files; prefetch them now, before
// any file is opened, so opening a file never touches the network.
const PREFETCH = hasWorkerFonts
  ? ['FoxitSymbol.pfb', 'FoxitDingbats.pfb']
  : [
      'FoxitSymbol.pfb',
      'FoxitDingbats.pfb',
      'LiberationSans-Regular.ttf',
      'LiberationSans-Bold.ttf',
      'LiberationSans-Italic.ttf',
      'LiberationSans-BoldItalic.ttf',
      'FoxitSerif.pfb',
      'FoxitSerifBold.pfb',
      'FoxitSerifItalic.pfb',
      'FoxitSerifBoldItalic.pfb',
      'FoxitFixed.pfb',
      'FoxitFixedBold.pfb'
    ];
const fontsReady = Promise.all(
  PREFETCH.map(async (name) => {
    try {
      const res = await fetch(`/pdfjs/standard_fonts/${name}`);
      if (res.ok) fontData.set(name, new Uint8Array(await res.arrayBuffer()));
    } catch {
      // Rendering falls back to substitute fonts.
    }
  })
);

class MemoryDataFactory {
  constructor(_options: unknown) {}
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    if (kind === 'standardFontDataUrl') {
      const cached = fontData.get(filename);
      if (cached) return cached;
    }
    // Rare (CJK character maps, JPEG 2000): load from this site and keep it.
    const dir = kind === 'cMapUrl' ? 'cmaps' : kind === 'wasmUrl' ? 'wasm' : 'standard_fonts';
    const res = await fetch(`/pdfjs/${dir}/${filename}`);
    if (!res.ok) throw new Error(`Missing ${filename}`);
    const data = new Uint8Array(await res.arrayBuffer());
    if (kind === 'standardFontDataUrl') fontData.set(filename, data);
    return data;
  }
}

// ---------------------------------------------------------------------------

type Doc = { pdf: pdfjs.PDFDocumentProxy; task: pdfjs.PDFDocumentLoadingTask };
const docs = new Map<string, Doc>();
const cancelled = new Set<number>();

class Cancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

async function openDoc(docId: string, bytes: Uint8Array, password?: string): Promise<OpenResult> {
  await fontsReady;
  const existing = docs.get(docId);
  if (existing) await existing.task.destroy();
  if (!looksLikePdf(bytes)) {
    const err = new Error('not-pdf');
    (err as Error & { code: string }).code = 'not-pdf';
    throw err;
  }
  const task = pdfjs.getDocument({
    data: bytes,
    password,
    ownerDocument: self as unknown as Document,
    CanvasFactory: OffscreenCanvasFactory,
    FilterFactory: NoFilterFactory,
    BinaryDataFactory: MemoryDataFactory,
    useWorkerFetch: false,
    useSystemFonts: hasWorkerFonts,
    disableFontFace: !hasWorkerFonts,
    isOffscreenCanvasSupported: true,
    disableWorkerRendering: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    cMapUrl: '/pdfjs/cmaps/',
    wasmUrl: '/pdfjs/wasm/',
    isEvalSupported: false,
    enableXfa: false,
    stopAtErrors: false,
    verbosity: 0
  } as Parameters<typeof pdfjs.getDocument>[0]);
  let pdf: pdfjs.PDFDocumentProxy;
  try {
    pdf = await task.promise;
  } catch (error) {
    await task.destroy().catch(() => {});
    const e = error as { name?: string; code?: number };
    if (e?.name === 'PasswordException') {
      const err = new Error(e.code === 2 ? 'wrong-password' : 'needs-password');
      (err as Error & { code: string }).code = e.code === 2 ? 'wrong-password' : 'needs-password';
      throw err;
    }
    const err = new Error('unreadable');
    (err as Error & { code: string }).code = 'unreadable';
    throw err;
  }
  docs.set(docId, { pdf, task });

  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    pages.push({ width: viewport.width, height: viewport.height, rotate: page.rotate });
    page.cleanup();
  }
  let title: string | null = null;
  try {
    const meta = await pdf.getMetadata();
    title = ((meta.info as { Title?: string })?.Title || '').trim() || null;
  } catch {
    title = null;
  }
  return { pageCount: pdf.numPages, pages, title };
}

async function renderPage(
  id: number,
  docId: string,
  pageIndex: number,
  scale: number,
  options: { forms?: boolean; background?: string } = {}
): Promise<OffscreenCanvas> {
  const doc = docs.get(docId);
  if (!doc) throw new Error('That file is no longer open.');
  const page = await doc.pdf.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale });
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
  const context = canvas.getContext('2d', { alpha: false })!;
  context.fillStyle = options.background ?? '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    canvasContext: context as unknown as CanvasRenderingContext2D,
    viewport,
    annotationMode: options.forms === false ? pdfjs.AnnotationMode.DISABLE : pdfjs.AnnotationMode.ENABLE_FORMS
  });
  const poll = setInterval(() => {
    if (cancelled.has(id)) task.cancel();
  }, 30);
  try {
    await task.promise;
  } catch (error) {
    if (cancelled.has(id)) throw new Cancelled();
    throw error;
  } finally {
    clearInterval(poll);
    page.cleanup();
  }
  return canvas;
}

// Thumbnails go through a queue; the newest requests (what the visitor is
// looking at) render first.
type ThumbJob = { id: number; docId: string; pageIndex: number; width: number };
const thumbQueue: ThumbJob[] = [];
let thumbsRunning = 0;
const THUMB_CONCURRENCY = 2;

function pumpThumbs() {
  while (thumbsRunning < THUMB_CONCURRENCY && thumbQueue.length) {
    const job = thumbQueue.pop()!;
    if (cancelled.has(job.id)) {
      cancelled.delete(job.id);
      continue;
    }
    thumbsRunning++;
    (async () => {
      try {
        const doc = docs.get(job.docId);
        if (!doc) throw new Error('That file is no longer open.');
        const page = await doc.pdf.getPage(job.pageIndex + 1);
        const base = page.getViewport({ scale: 1 });
        page.cleanup();
        const canvas = await renderPage(job.id, job.docId, job.pageIndex, job.width / base.width);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
        post({ id: job.id, kind: 'result', value: blob });
      } catch (error) {
        post({ id: job.id, kind: 'error', error: serializeError(error) });
      } finally {
        cancelled.delete(job.id);
        thumbsRunning--;
        pumpThumbs();
      }
    })();
  }
}

type ExportArgs = {
  docId: string;
  pages: number[];
  dpi: number;
  format: 'png' | 'jpeg';
  baseName: string;
};

async function exportImages(id: number, args: ExportArgs) {
  const files: { name: string; mime: string; bytes: Uint8Array }[] = [];
  const mime = args.format === 'png' ? 'image/png' : 'image/jpeg';
  const pad = String(Math.max(...args.pages) + 1).length;
  for (let n = 0; n < args.pages.length; n++) {
    if (cancelled.has(id)) throw new Cancelled();
    const pageIndex = args.pages[n];
    post({ id, kind: 'progress', fraction: n / args.pages.length, label: `Page ${n + 1} of ${args.pages.length}` });
    const canvas = await renderPage(id, args.docId, pageIndex, args.dpi / 72, { forms: true });
    const blob = await canvas.convertToBlob({ type: mime, quality: 0.92 });
    canvas.width = canvas.height = 0;
    files.push({
      name: `${args.baseName}-page-${String(pageIndex + 1).padStart(pad, '0')}.${args.format === 'png' ? 'png' : 'jpg'}`,
      mime,
      bytes: new Uint8Array(await blob.arrayBuffer())
    });
    // Let cancel messages in between pages.
    await new Promise((r) => setTimeout(r, 0));
  }
  if (files.length === 1) return { files };
  post({ id, kind: 'progress', fraction: 0.98, label: 'Packing the ZIP' });
  const zip = zipSync(Object.fromEntries(files.map((f) => [f.name, [f.bytes, { level: 0 }]])));
  return {
    files: [{ name: `${args.baseName}-images.zip`, mime: 'application/zip', bytes: zip }],
    count: files.length
  };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, op, args } = event.data;
  if (op === 'cancel') {
    cancelled.add((args as { id: number }).id);
    const i = thumbQueue.findIndex((j) => j.id === (args as { id: number }).id);
    if (i >= 0) {
      const [job] = thumbQueue.splice(i, 1);
      post({ id: job.id, kind: 'error', error: { name: 'CancelledError', message: 'Cancelled' } });
    }
    return;
  }
  if (op === 'thumb') {
    thumbQueue.push({ id, ...(args as Omit<ThumbJob, 'id'>) });
    pumpThumbs();
    return;
  }
  try {
    let value: unknown;
    let transfer: Transferable[] = [];
    if (op === 'open') {
      const a = args as { docId: string; bytes: Uint8Array; password?: string };
      value = await openDoc(a.docId, a.bytes, a.password);
    } else if (op === 'close') {
      const a = args as { docId: string };
      const doc = docs.get(a.docId);
      docs.delete(a.docId);
      if (doc) await doc.task.destroy();
      value = true;
    } else if (op === 'page') {
      const a = args as { docId: string; pageIndex: number; width: number; forms?: boolean };
      const doc = docs.get(a.docId);
      if (!doc) throw new Error('That file is no longer open.');
      const page = await doc.pdf.getPage(a.pageIndex + 1);
      const base = page.getViewport({ scale: 1 });
      const canvas = await renderPage(id, a.docId, a.pageIndex, a.width / base.width, { forms: a.forms });
      value = await canvas.convertToBlob({ type: 'image/png' });
    } else if (op === 'export-images') {
      const result = await exportImages(id, args as ExportArgs);
      value = result;
      transfer = result.files.map((f) => f.bytes.buffer as ArrayBuffer);
    } else if (op === 'ping') {
      value = true;
    } else {
      throw new Error(`Unknown operation ${op}`);
    }
    post({ id, kind: 'result', value }, transfer);
  } catch (error) {
    post({ id, kind: 'error', error: serializeError(error) });
  } finally {
    cancelled.delete(id);
  }
};

post({ id: 0, kind: 'ready' });
