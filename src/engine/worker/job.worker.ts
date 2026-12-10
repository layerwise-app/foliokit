/**
 * The job worker: every PDF this app writes is built here with pdf-lib, off
 * the main thread. Jobs report progress and stop at the next checkpoint when
 * cancelled.
 */
import { config } from '~/foliokit.config';
import { assemble, type AssembleOptions, type PageSpec, type SourceInput } from '../pdf/assemble';
import { analyzeCompression, compressPdf } from '../pdf/compress';
import { CancelledError, type JobContext, type OutputFile } from '../pdf/context';
import { fillForm, readForm, type FieldValue } from '../pdf/forms';
import { sniffImage } from '../pdf/image-files';
import { imagesToPdf, type ImageInput, type ImagesToPdfOptions } from '../pdf/images';
import { baseName } from '../pdf/load';
import { splitPdf, type SplitMode } from '../pdf/split';
import {
  addPageNumbers,
  addWatermark,
  applyPlacements,
  type PageNumberOptions,
  type Placement,
  type WatermarkOptions
} from '../pdf/stamp';
import { zipSync } from 'fflate';
import {
  serializeError,
  watchWorkerNetwork,
  type WorkerRequest,
  type WorkerResponse
} from '../protocol';
import { browserCodec } from './browser-codec';

declare const self: {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  fonts?: unknown;
};
const post = (msg: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(msg, transfer);
watchWorkerNetwork(post);

const cancelled = new Set<number>();

/** Resolves on the next task, letting queued messages (cancel) run first. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
}

function contextFor(id: number): JobContext {
  let lastYield = performance.now();
  return {
    progress(fraction, label) {
      post({ id, kind: 'progress', fraction: Math.max(0, Math.min(1, fraction)), label });
    },
    async checkpoint() {
      if (performance.now() - lastYield > 12) {
        await nextTask();
        lastYield = performance.now();
      }
      if (cancelled.has(id)) throw new CancelledError();
    }
  };
}

function pdfFile(name: string, bytes: Uint8Array): OutputFile {
  return { name, mime: 'application/pdf', bytes };
}

function zipIfMany(files: OutputFile[], zipName: string): OutputFile[] {
  if (files.length <= 1) return files;
  const zip = zipSync(Object.fromEntries(files.map((f) => [f.name, [f.bytes, { level: 0 }]])));
  return [{ name: zipName, mime: 'application/zip', bytes: zip }];
}

type PrepareImageInput = { name: string; type: string; bytes: Uint8Array };

/**
 * Normalizes an image for embedding: JPEG and PNG pass through untouched;
 * other formats (and JPEGs turned by EXIF) are decoded once and re-encoded.
 */
async function prepareImage(input: PrepareImageInput) {
  const header = sniffImage(input.bytes);
  if ((header.kind === 'jpeg' && header.orientation === 1 && header.width > 0) || (header.kind === 'png' && header.width > 0)) {
    const thumb = await thumbnail(input.bytes, input.type || (header.kind === 'png' ? 'image/png' : 'image/jpeg'));
    return { kind: header.kind, bytes: input.bytes, width: header.width, height: header.height, thumb };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([input.bytes as BlobPart], { type: input.type }));
  } catch {
    const error = new Error(`This browser can’t read ${input.name}.`);
    (error as Error & { code: string }).code = 'unsupported-image';
    throw error;
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  // Keep transparency as PNG; photos become high-quality JPEG.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let transparent = false;
  for (let i = 3; i < pixels.length; i += 4 * 97) {
    if (pixels[i] < 250) {
      transparent = true;
      break;
    }
  }
  const blob = await canvas.convertToBlob(transparent ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const thumb = await thumbnail(bytes, blob.type);
  return { kind: transparent ? 'png' : 'jpeg', bytes, width: canvas.width, height: canvas.height, thumb };
}

async function thumbnail(bytes: Uint8Array, type: string): Promise<Blob> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/png' });
}

async function run(id: number, op: string, args: any): Promise<{ value: unknown; transfer?: Transferable[] }> {
  const ctx = contextFor(id);
  const withFiles = (files: OutputFile[], extra: Record<string, unknown> = {}) => ({
    value: { files, ...extra },
    transfer: files.map((f) => f.bytes.buffer as ArrayBuffer)
  });

  switch (op) {
    case 'assemble': {
      const a = args as { sources: SourceInput[]; pages: PageSpec[]; options: AssembleOptions; outputName: string };
      if (a.pages.length > config.limits.maxPagesPerJob) throw new Error(`A job can have at most ${config.limits.maxPagesPerJob} pages.`);
      const bytes = await assemble(a.sources, a.pages, a.options, ctx);
      return withFiles([pdfFile(a.outputName, bytes)], { pageCount: a.pages.length });
    }
    case 'split': {
      const a = args as { source: SourceInput; split: SplitMode };
      const files = await splitPdf(a.source, a.split, ctx);
      return withFiles(zipIfMany(files, `${baseName(a.source.name)}-split.zip`), { count: files.length });
    }
    case 'compress-analyze': {
      const a = args as { source: SourceInput };
      return { value: await analyzeCompression(a.source.bytes, a.source.password, config.compression.levels, browserCodec, ctx) };
    }
    case 'compress': {
      const a = args as { source: SourceInput; level: keyof typeof config.compression.levels };
      const result = await compressPdf(a.source.bytes, a.source.password, config.compression.levels[a.level], browserCodec, ctx);
      const name = `${baseName(a.source.name)}-compressed.pdf`;
      // Copy so the visitor's original bytes are never transferred away.
      const bytes = result.noSaving ? result.bytes.slice() : result.bytes;
      return withFiles([pdfFile(name, bytes)], { noSaving: result.noSaving, imagesRecoded: result.imagesRecoded });
    }
    case 'page-numbers': {
      const a = args as { source: SourceInput; options: PageNumberOptions };
      const bytes = await addPageNumbers(a.source.bytes, a.source.password, a.options, ctx);
      return withFiles([pdfFile(`${baseName(a.source.name)}-numbered.pdf`, bytes)]);
    }
    case 'watermark': {
      const a = args as { source: SourceInput; options: WatermarkOptions };
      const bytes = await addWatermark(a.source.bytes, a.source.password, a.options, ctx);
      return withFiles([pdfFile(`${baseName(a.source.name)}-watermarked.pdf`, bytes)]);
    }
    case 'sign': {
      const a = args as { source: SourceInput; placements: Placement[] };
      const bytes = await applyPlacements(a.source.bytes, a.source.password, a.placements, ctx);
      return withFiles([pdfFile(`${baseName(a.source.name)}-signed.pdf`, bytes)]);
    }
    case 'form-read': {
      const a = args as { source: SourceInput };
      return { value: await readForm(a.source.bytes, a.source.password) };
    }
    case 'form-fill': {
      const a = args as { source: SourceInput; values: Record<string, FieldValue>; flatten: boolean };
      const bytes = await fillForm(a.source.bytes, a.source.password, a.values, a.flatten, ctx);
      return withFiles([pdfFile(`${baseName(a.source.name)}-filled.pdf`, bytes)]);
    }
    case 'images-to-pdf': {
      const a = args as { images: ImageInput[]; options: ImagesToPdfOptions; outputName: string };
      const bytes = await imagesToPdf(a.images, a.options, ctx);
      return withFiles([pdfFile(a.outputName, bytes)], { pageCount: a.images.length });
    }
    case 'prepare-image': {
      return { value: await prepareImage(args as PrepareImageInput) };
    }
    case 'ping':
      return { value: true };
    default:
      throw new Error(`Unknown operation ${op}`);
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, op, args } = event.data;
  if (op === 'cancel') {
    cancelled.add((args as { id: number }).id);
    return;
  }
  try {
    const { value, transfer } = await run(id, op, args);
    post({ id, kind: 'result', value }, transfer ?? []);
  } catch (error) {
    post({ id, kind: 'error', error: serializeError(error) });
  } finally {
    cancelled.delete(id);
  }
};

post({ id: 0, kind: 'ready' });
