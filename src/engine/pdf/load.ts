import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';

import { PdfOpenError, looksLikePdf } from './errors';

export { PdfOpenError, looksLikePdf, openErrorMessage, type OpenErrorCode } from './errors';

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
