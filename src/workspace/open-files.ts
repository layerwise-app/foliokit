import { config } from '~/foliokit.config';
import { EngineError, jobWorker, renderWorker } from '~/engine/client';
import { markFileOpened } from '~/engine/network';
import { openErrorMessage, type OpenErrorCode } from '~/engine/pdf/errors';
import type { OpenResult } from '~/engine/protocol';
import type { ToolInfo } from '~/tools/catalog';
import { formatBytes } from './use-job';
import { uid, type SourceFile, type Workspace } from './store';

export type IncomingFile = { name: string; type: string; size: number; read: () => Promise<ArrayBuffer> };

export function fromFile(file: File): IncomingFile {
  return { name: file.name, type: file.type, size: file.size, read: () => file.arrayBuffer() };
}

const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;
const isPdf = (f: IncomingFile) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f: IncomingFile) => f.type.startsWith('image/') || IMAGE_EXT.test(f.name);

export type OpenReport = { skipped: string[] };

/**
 * Opens dropped or chosen files into the workspace. PDFs are parsed by the
 * render worker (which also gives page sizes); images are normalized by the
 * job worker. Nothing leaves the device.
 */
export async function openFiles(ws: Workspace, incoming: IncomingFile[], tool: ToolInfo): Promise<OpenReport> {
  const skipped: string[] = [];
  const state = ws.getState();
  let list = incoming;

  if (!tool.multiple) {
    if (list.length > 1) skipped.push(`Only one file at a time here; opened ${list[0].name}.`);
    list = list.slice(0, 1);
    // A new file replaces the current one.
    if (list.length && state.files.length) ws.reset();
  }
  const room = tool.multiple ? config.limits.maxFilesPerMerge - ws.getState().files.length : 1;
  if (list.length > room) {
    skipped.push(`A job takes at most ${config.limits.maxFilesPerMerge} files; ${list.length - Math.max(0, room)} were left out.`);
    list = list.slice(0, Math.max(0, room));
  }

  await Promise.all(
    list.map(async (file) => {
      const wantPdf = tool.accept === 'pdf';
      if (wantPdf ? !isPdf(file) : !isImage(file)) {
        skipped.push(`${file.name} isn’t ${wantPdf ? 'a PDF' : 'an image'}.`);
        return;
      }
      if (file.size > config.limits.maxFileBytes) {
        skipped.push(`${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(config.limits.maxFileBytes)}.`);
        return;
      }
      const id = uid('f');
      const colorIndex = ws.getState().files.reduce((m, f) => Math.max(m, f.colorIndex + 1), 0) % config.colors.fileEdges.length;
      const placeholder: SourceFile = {
        id,
        name: file.name,
        size: file.size,
        kind: wantPdf ? 'pdf' : 'image',
        bytes: new Uint8Array(),
        colorIndex,
        status: 'opening',
        pages: []
      };
      ws.addFile(placeholder);
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.read());
      } catch {
        ws.updateFile(id, { status: 'error', error: 'This file couldn’t be read from your device.' });
        return;
      }
      ws.updateFile(id, { bytes });
      if (wantPdf) await openPdfFile(ws, id);
      else await openImageFile(ws, id, file.type);
    })
  );
  return { skipped };
}

/** Opens (or re-opens with a password) a PDF already in the workspace. */
export async function openPdfFile(ws: Workspace, id: string, password?: string) {
  const file = ws.getState().files.find((f) => f.id === id);
  if (!file) return;
  ws.updateFile(id, { status: 'opening', error: undefined });
  try {
    const result = await renderWorker().call<OpenResult>('open', { docId: id, bytes: file.bytes, password });
    const total = ws.getState().pages.length + result.pageCount;
    if (total > config.limits.maxPagesPerJob) {
      ws.updateFile(id, {
        status: 'error',
        error: `This would make ${total.toLocaleString()} pages; a job can have at most ${config.limits.maxPagesPerJob.toLocaleString()}.`
      });
      return;
    }
    ws.updateFile(id, { status: 'ready', pages: result.pages, password });
    ws.addPages(id, result.pageCount);
    if (ws.getState().files.filter((f) => f.status === 'ready').length === 1) markFileOpened();
  } catch (error) {
    const code = (error as EngineError).code as OpenErrorCode | undefined;
    if (code === 'needs-password' || code === 'wrong-password') {
      ws.updateFile(id, { status: 'locked', error: password === undefined ? undefined : openErrorMessage('wrong-password') });
    } else {
      ws.updateFile(id, { status: 'error', error: openErrorMessage(code === 'not-pdf' ? 'not-pdf' : 'unreadable') });
    }
  }
}

async function openImageFile(ws: Workspace, id: string, type: string) {
  const file = ws.getState().files.find((f) => f.id === id)!;
  try {
    const prepared = await jobWorker().call<{ kind: 'jpeg' | 'png'; bytes: Uint8Array; width: number; height: number; thumb: Blob }>(
      'prepare-image',
      { name: file.name, type, bytes: file.bytes }
    );
    ws.updateFile(id, {
      status: 'ready',
      image: { kind: prepared.kind, bytes: prepared.bytes, width: prepared.width, height: prepared.height, thumbUrl: URL.createObjectURL(prepared.thumb) },
      pages: [{ width: prepared.width, height: prepared.height, rotate: 0 }]
    });
    ws.addPages(id, 1);
    if (ws.getState().files.filter((f) => f.status === 'ready').length === 1) markFileOpened();
  } catch (error) {
    const heic = /\.(heic|heif)$/i.test(file.name);
    ws.updateFile(id, {
      status: 'error',
      error: heic
        ? 'This browser can’t read HEIC photos. Open it in Safari, or export it as JPEG first.'
        : (error as Error).message || 'This image couldn’t be read.'
    });
  }
}

/** Loads the tool's sample files from this site (before any file is open). */
export async function loadSamples(paths: string[]): Promise<IncomingFile[]> {
  return Promise.all(
    paths.map(async (path) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error('The sample files couldn’t be loaded.');
      const blob = await res.blob();
      const name = path.split('/').pop()!;
      return { name, type: blob.type || (name.endsWith('.pdf') ? 'application/pdf' : ''), size: blob.size, read: () => blob.arrayBuffer() };
    })
  );
}
