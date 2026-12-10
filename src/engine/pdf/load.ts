import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';

export type OpenErrorCode =
  | 'not-pdf'
  | 'needs-password'
  | 'wrong-password'
  | 'unreadable'
  | 'too-large'
  | 'too-many-pages'
  | 'no-pages';

/** A file that can't be opened, with a message written for the visitor. */
export class PdfOpenError extends Error {
  code: OpenErrorCode;
  constructor(code: OpenErrorCode, message?: string) {
    super(message ?? openErrorMessage(code));
    this.name = 'PdfOpenError';
    this.code = code;
  }
}

export function openErrorMessage(code: OpenErrorCode): string {
  switch (code) {
    case 'not-pdf':
      return 'This isn’t a PDF. Check that you picked the right file.';
    case 'needs-password':
      return 'This PDF is locked with a password.';
    case 'wrong-password':
      return 'That password didn’t unlock the file. Check it and try again.';
    case 'unreadable':
      return 'This PDF is damaged or uses features Foliokit can’t read, so it can’t be opened.';
    case 'too-large':
      return 'This file is larger than the limit.';
    case 'too-many-pages':
      return 'This job has more pages than the limit.';
    case 'no-pages':
      return 'This PDF has no pages.';
  }
}

/** True when the bytes start like a PDF (the header may follow junk). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i < head.length - 4; i++) {
    if (
      head[i] === 0x25 && // %
      head[i + 1] === 0x50 && // P
      head[i + 2] === 0x44 && // D
      head[i + 3] === 0x46 // F
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Loads a PDF for writing. Encrypted files are decrypted in memory with the
 * password; files locked with an empty user password open without asking.
 */
export async function openPdf(
  bytes: Uint8Array,
  password?: string
): Promise<PDFDocument> {
  if (!looksLikePdf(bytes)) throw new PdfOpenError('not-pdf');

  let probe: PDFDocument;
  try {
    probe = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false
    });
  } catch {
    throw new PdfOpenError('unreadable');
  }

  let doc = probe;
  if (probe.isEncrypted) {
    const attempts = password === undefined ? [''] : [password];
    let opened: PDFDocument | null = null;
    for (const attempt of attempts) {
      try {
        opened = await PDFDocument.load(bytes, {
          password: attempt,
          updateMetadata: false
        });
        break;
      } catch {
        opened = null;
      }
    }
    if (!opened) {
      throw new PdfOpenError(
        password === undefined ? 'needs-password' : 'wrong-password'
      );
    }
    stripEncryption(opened);
    doc = opened;
  }

  let count: number;
  try {
    count = doc.getPageCount();
    // Touch every page so a broken page tree fails here, not mid-job.
    doc.getPages().forEach((page) => page.getSize());
  } catch {
    throw new PdfOpenError('unreadable');
  }
  if (count === 0) throw new PdfOpenError('no-pages');
  return doc;
}

/**
 * The decrypted document keeps its old encryption dictionary as a loose
 * object, which readers would mistake for live encryption. Remove it so the
 * saved copy opens without a password.
 */
function stripEncryption(doc: PDFDocument) {
  const context = doc.context;
  delete context.trailerInfo.Encrypt;
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (
      obj instanceof PDFDict &&
      obj.get(PDFName.of('Filter')) === PDFName.of('Standard') &&
      obj.has(PDFName.of('O')) &&
      obj.has(PDFName.of('U'))
    ) {
      context.delete(ref);
    }
  }
}

/** Saves with settings that keep files small and widely readable. */
export async function savePdf(doc: PDFDocument): Promise<Uint8Array> {
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]{2,5}$/i, '') || 'document';
}
