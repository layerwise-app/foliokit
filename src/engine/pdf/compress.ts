import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFObject
} from '@cantoo/pdf-lib';
import { unzlibSync, zlibSync } from 'fflate';
import type { CompressionLevel, CompressionLevelId } from '~/foliokit.config';
import { silentContext, type JobContext } from './context';
import { openPdf, savePdf, type OpenErrorCode } from './load';
import { removeUnreachable } from './cleanup';

/** Decodes an image, resizes it, and encodes it as an RGB JPEG. */
export type ImageCodec = {
  toJpeg(
    input: RasterInput,
    width: number,
    height: number,
    quality: number
  ): Promise<Uint8Array>;
};

export type RasterInput =
  | { kind: 'jpeg'; bytes: Uint8Array; width: number; height: number; components: 1 | 3 }
  | { kind: 'raw'; data: Uint8Array; width: number; height: number; components: 1 | 3 };

type ImageCandidate = {
  ref: PDFRef;
  bytes: number;
  width: number;
  height: number;
  kind: 'jpeg' | 'raw';
  components: 1 | 3;
  /** Largest page (long side, inches) this image appears on. */
  pageInches: number;
};

export type CompressAnalysis = {
  inputBytes: number;
  pageCount: number;
  imageCount: number;
  /** Bytes held in images Foliokit can re-encode. */
  imageBytes: number;
  estimates: Record<CompressionLevelId, number>;
};

export type CompressResult = {
  bytes: Uint8Array;
  /** True when no level could make the file smaller; `bytes` is the input (unlocked, if it had a password). */
  noSaving: boolean;
  imagesRecoded: number;
};

const N = (n: string) => PDFName.of(n);

// ---------------------------------------------------------------------------
// Finding images

function filterName(dict: PDFDict): string | null | 'unsupported' {
  const filter = dict.lookup(N('Filter'));
  if (filter === undefined) return null;
  if (filter instanceof PDFName) return filter.decodeText();
  if (filter instanceof PDFArray) {
    if (filter.size() === 0) return null;
    if (filter.size() === 1) {
      const only = filter.lookup(0);
      if (only instanceof PDFName) return only.decodeText();
    }
  }
  return 'unsupported';
}

function colorComponents(doc: PDFDocument, dict: PDFDict): 1 | 3 | null {
  const cs = dict.lookup(N('ColorSpace'));
  if (cs === N('DeviceRGB')) return 3;
  if (cs === N('DeviceGray')) return 1;
  if (cs instanceof PDFArray && cs.size() === 2 && cs.lookup(0) === N('ICCBased')) {
    const profile = doc.context.lookup(cs.get(1));
    if (profile instanceof PDFStream) {
      const n = profile.dict.lookup(N('N'));
      if (n instanceof PDFNumber && (n.asNumber() === 1 || n.asNumber() === 3)) {
        return n.asNumber() as 1 | 3;
      }
    }
  }
  return null;
}

function num(dict: PDFDict, key: string): number | null {
  const v = dict.lookup(N(key));
  return v instanceof PDFNumber ? v.asNumber() : null;
}

/** Maps each image to the largest page it is drawn on, in inches. */
function imagePlacement(doc: PDFDocument): Map<string, number> {
  const sizes = new Map<string, number>();
  const visitResources = (resources: PDFObject | undefined, inches: number, seen: Set<string>) => {
    const res = resources instanceof PDFRef ? doc.context.lookup(resources) : resources;
    if (!(res instanceof PDFDict)) return;
    const xobjects = res.lookup(N('XObject'));
    if (!(xobjects instanceof PDFDict)) return;
    for (const [, value] of xobjects.entries()) {
      if (!(value instanceof PDFRef)) continue;
      const key = value.toString();
      const obj = doc.context.lookup(value);
      if (!(obj instanceof PDFStream)) continue;
      const subtype = obj.dict.lookup(N('Subtype'));
      if (subtype === N('Image')) {
        sizes.set(key, Math.max(sizes.get(key) ?? 0, inches));
      } else if (subtype === N('Form') && !seen.has(key)) {
        seen.add(key);
        visitResources(obj.dict.get(N('Resources')), inches, seen);
      }
    }
  };
  for (const page of doc.getPages()) {
    const { width, height } = page.getMediaBox();
    const inches = Math.max(Math.abs(width), Math.abs(height)) / 72;
    visitResources(page.node.Resources(), inches, new Set());
  }
  return sizes;
}

function findCandidates(doc: PDFDocument): ImageCandidate[] {
  const placement = imagePlacement(doc);
  const smasks = new Set<string>();
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.dict.lookup(N('Subtype')) !== N('Image')) continue;
    const smask = obj.dict.get(N('SMask'));
    if (smask instanceof PDFRef) smasks.add(smask.toString());
    images.push([ref, obj]);
  }

  const out: ImageCandidate[] = [];
  for (const [ref, stream] of images) {
    const dict = stream.dict;
    if (smasks.has(ref.toString())) continue;
    if (dict.lookup(N('ImageMask'))?.toString() === 'true') continue;
    if (dict.has(N('Decode')) || dict.lookup(N('Mask')) instanceof PDFArray) continue;
    const width = num(dict, 'Width');
    const height = num(dict, 'Height');
    if (!width || !height || width * height < 96 * 96) continue;
    const components = colorComponents(doc, dict);
    if (!components) continue;
    const filter = filterName(dict);
    const bytes = stream.getContents().length;
    let kind: 'jpeg' | 'raw';
    if (filter === 'DCTDecode') kind = 'jpeg';
    else if ((filter === 'FlateDecode' || filter === null) && num(dict, 'BitsPerComponent') === 8) kind = 'raw';
    else continue;
    out.push({
      ref,
      bytes,
      width,
      height,
      kind,
      components,
      pageInches: placement.get(ref.toString()) ?? 11.7
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Decoding raw (Flate) images

function decodeParms(dict: PDFDict): PDFDict | undefined {
  const parms = dict.lookup(N('DecodeParms'));
  if (parms instanceof PDFDict) return parms;
  if (parms instanceof PDFArray && parms.size() === 1) {
    const only = parms.lookup(0);
    if (only instanceof PDFDict) return only;
  }
  return undefined;
}

/** Reverses PNG row filters (predictors 10-15). */
export function unpredictPng(data: Uint8Array, columns: number, colors: number): Uint8Array {
  const bpp = colors;
  const rowBytes = columns * colors;
  const rows = Math.floor(data.length / (rowBytes + 1));
  const out = new Uint8Array(rows * rowBytes);
  let prev = new Uint8Array(rowBytes);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowBytes + 1)];
    const src = data.subarray(r * (rowBytes + 1) + 1, (r + 1) * (rowBytes + 1));
    const cur = out.subarray(r * rowBytes, (r + 1) * rowBytes);
    for (let i = 0; i < rowBytes; i++) {
      const left = i >= bpp ? cur[i - bpp] : 0;
      const up = prev[i];
      const upLeft = i >= bpp ? prev[i - bpp] : 0;
      let v = src[i];
      switch (type) {
        case 1: v += left; break;
        case 2: v += up; break;
        case 3: v += (left + up) >> 1; break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          v += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          break;
        }
      }
      cur[i] = v & 0xff;
    }
    prev = cur;
  }
  return out;
}

function decodeRaw(stream: PDFRawStream, c: ImageCandidate): Uint8Array | null {
  const dict = stream.dict;
  let data = stream.getContents();
  if (filterName(dict) === 'FlateDecode') {
    try {
      data = unzlibSync(data);
    } catch {
      return null;
    }
  }
  const parms = decodeParms(dict);
  const predictor = parms ? num(parms, 'Predictor') ?? 1 : 1;
  if (predictor >= 10) {
    const colors = (parms && num(parms, 'Colors')) ?? 1;
    const columns = (parms && num(parms, 'Columns')) ?? 1;
    if (colors !== c.components || columns !== c.width) return null;
    data = unpredictPng(data, columns, colors);
  } else if (predictor !== 1) {
    return null;
  }
  if (data.length < c.width * c.height * c.components) return null;
  return data;
}

/** True when a raw image looks like a photo or scan rather than flat art. */
function isPhotographic(data: Uint8Array, components: number): boolean {
  const colors = new Set<number>();
  const pixels = data.length / components;
  const step = Math.max(1, Math.floor(pixels / 4000));
  for (let p = 0; p < pixels; p += step) {
    const i = p * components;
    const key = components === 3 ? (data[i] << 16) | (data[i + 1] << 8) | data[i + 2] : data[i];
    colors.add(key >> (components === 3 ? 2 : 1));
    if (colors.size > 160) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Re-encoding

function targetSize(c: ImageCandidate, dpi: number) {
  const longest = Math.max(c.width, c.height);
  const target = Math.ceil(c.pageInches * dpi);
  const scale = Math.min(1, target / longest);
  return {
    width: Math.max(1, Math.round(c.width * scale)),
    height: Math.max(1, Math.round(c.height * scale)),
    scale
  };
}

async function recodeImage(
  doc: PDFDocument,
  c: ImageCandidate,
  level: CompressionLevel,
  codec: ImageCodec
): Promise<Uint8Array | null> {
  const stream = doc.context.lookup(c.ref);
  if (!(stream instanceof PDFRawStream)) return null;
  const { width, height, scale } = targetSize(c, level.dpi);
  let input: RasterInput;
  if (c.kind === 'jpeg') {
    input = { kind: 'jpeg', bytes: stream.getContents(), width: c.width, height: c.height, components: c.components };
  } else {
    const data = decodeRaw(stream, c);
    if (!data) return null;
    // Flat art (logos, charts) blurs as JPEG; leave it alone.
    if (!isPhotographic(data, c.components)) return null;
    input = { kind: 'raw', data, width: c.width, height: c.height, components: c.components };
  }
  if (scale === 1 && c.kind === 'jpeg' && level.jpegQuality >= 0.9) return null;
  try {
    return await codec.toJpeg(input, width, height, level.jpegQuality);
  } catch {
    return null;
  }
}

function replaceImage(doc: PDFDocument, c: ImageCandidate, jpeg: Uint8Array, width: number, height: number) {
  const old = doc.context.lookup(c.ref) as PDFRawStream;
  const dict = old.dict.clone(doc.context);
  dict.set(N('Filter'), N('DCTDecode'));
  dict.delete(N('DecodeParms'));
  dict.set(N('Width'), PDFNumber.of(width));
  dict.set(N('Height'), PDFNumber.of(height));
  dict.set(N('BitsPerComponent'), PDFNumber.of(8));
  dict.set(N('Length'), PDFNumber.of(jpeg.length));
  // Encoders write RGB JPEGs; a grayscale source becomes RGB.
  if (c.components === 1) dict.set(N('ColorSpace'), N('DeviceRGB'));
  doc.context.assign(c.ref, PDFRawStream.of(dict, jpeg));
}

// ---------------------------------------------------------------------------
// Light clean-up

function removeMetadata(doc: PDFDocument) {
  const title = doc.getTitle();
  doc.catalog.delete(N('Metadata'));
  doc.catalog.delete(N('PieceInfo'));
  const infoRef = doc.context.trailerInfo.Info;
  const info = doc.context.obj({}) as PDFDict;
  if (title) info.set(N('Title'), doc.context.obj(title));
  if (infoRef instanceof PDFRef) doc.context.assign(infoRef, info);
  else doc.context.trailerInfo.Info = doc.context.register(info);
  for (const page of doc.getPages()) {
    page.node.delete(N('Thumb'));
    page.node.delete(N('PieceInfo'));
    page.node.delete(N('Metadata'));
  }
}

/** Flate-compresses streams that were stored without any filter. */
function deflateLooseStreams(doc: PDFDocument) {
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.dict.has(N('Filter'))) continue;
    const type = obj.dict.lookup(N('Type'));
    if (type === N('XRef') || type === N('ObjStm')) continue;
    const contents = obj.getContents();
    if (contents.length < 128) continue;
    const packed = zlibSync(contents, { level: 9 });
    if (packed.length >= contents.length) continue;
    const dict = obj.dict.clone(doc.context);
    dict.set(N('Filter'), N('FlateDecode'));
    dict.set(N('Length'), PDFNumber.of(packed.length));
    doc.context.assign(ref, PDFRawStream.of(dict, packed));
  }
}

function lightCleanup(doc: PDFDocument) {
  removeMetadata(doc);
  deflateLooseStreams(doc);
  removeUnreachable(doc);
}

// ---------------------------------------------------------------------------
// Public API

export async function analyzeCompression(
  bytes: Uint8Array,
  password: string | undefined,
  levels: Record<CompressionLevelId, CompressionLevel>,
  codec: ImageCodec,
  ctx: JobContext = silentContext
): Promise<CompressAnalysis> {
  ctx.progress(0.05, 'Measuring');
  const doc = await openPdf(bytes, password);
  const candidates = findCandidates(doc);
  await ctx.checkpoint();

  ctx.progress(0.2, 'Measuring a clean-up');
  lightCleanup(doc);
  const lightBytes = Math.min(bytes.length, (await savePdf(doc)).length);
  await ctx.checkpoint();

  const estimates = { light: lightBytes } as Record<CompressionLevelId, number>;
  const ids = (Object.keys(levels) as CompressionLevelId[]).filter((id) => levels[id].recodeImages);
  // Sample the largest images and extrapolate bytes per output pixel.
  const sample = [...candidates].sort((a, b) => b.bytes - a.bytes).slice(0, 3);
  for (let l = 0; l < ids.length; l++) {
    const level = levels[ids[l]];
    let sampleBytes = 0;
    let samplePixels = 0;
    let sampleOriginal = 0;
    for (let i = 0; i < sample.length; i++) {
      ctx.progress(0.3 + (0.7 * (l * sample.length + i)) / (ids.length * Math.max(1, sample.length)), 'Estimating');
      await ctx.checkpoint();
      const c = sample[i];
      const out = await recodeImage(doc, c, level, codec);
      if (!out) continue;
      const t = targetSize(c, level.dpi);
      sampleBytes += Math.min(out.length, c.bytes);
      samplePixels += t.width * t.height;
      sampleOriginal += c.bytes;
    }
    let saved = 0;
    if (samplePixels > 0) {
      const perPixel = sampleBytes / samplePixels;
      const kept = sampleBytes / sampleOriginal;
      for (const c of candidates) {
        const t = targetSize(c, level.dpi);
        const estimate = Math.min(c.bytes, Math.max(perPixel * t.width * t.height, c.bytes * kept * 0.5));
        saved += c.bytes - estimate;
      }
    }
    estimates[ids[l]] = Math.max(0, Math.min(bytes.length, Math.round(lightBytes - saved)));
  }

  return {
    inputBytes: bytes.length,
    pageCount: doc.getPageCount(),
    imageCount: candidates.length,
    imageBytes: candidates.reduce((s, c) => s + c.bytes, 0),
    estimates
  };
}

export async function compressPdf(
  bytes: Uint8Array,
  password: string | undefined,
  level: CompressionLevel,
  codec: ImageCodec,
  ctx: JobContext = silentContext
): Promise<CompressResult> {
  ctx.progress(0.02, 'Reading the file');
  const doc = await openPdf(bytes, password);
  let imagesRecoded = 0;

  if (level.recodeImages) {
    const candidates = findCandidates(doc);
    for (let i = 0; i < candidates.length; i++) {
      await ctx.checkpoint();
      ctx.progress(0.05 + (0.8 * i) / candidates.length, `Image ${i + 1} of ${candidates.length}`);
      const c = candidates[i];
      const jpeg = await recodeImage(doc, c, level, codec);
      // Keep the original whenever re-encoding wouldn't save at least 5%.
      if (jpeg && jpeg.length < c.bytes * 0.95) {
        const t = targetSize(c, level.dpi);
        replaceImage(doc, c, jpeg, t.width, t.height);
        imagesRecoded++;
      }
    }
  }

  ctx.progress(0.88, 'Cleaning up');
  await ctx.checkpoint();
  lightCleanup(doc);
  ctx.progress(0.93, 'Writing the PDF');
  const out = await savePdf(doc);
  if (out.length >= bytes.length) {
    // A locked file comes back unlocked, like every other output, rather
    // than as the original that would ask for its password again.
    return { bytes: password ? out : bytes, noSaving: true, imagesRecoded: password ? imagesRecoded : 0 };
  }
  return { bytes: out, noSaving: false, imagesRecoded };
}

export type { OpenErrorCode };
