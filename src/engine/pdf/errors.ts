// Open errors, kept free of pdf-lib so the page bundle can show them.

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
