import { PDFArray, PDFDict, PDFStream, PDFRef, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

/** Deletes objects nothing points to. */
export function removeUnreachable(doc: PDFDocument) {
  const ctx = doc.context;
  const reached = new Set<string>();
  const queue: PDFObject[] = [];
  const push = (o: PDFObject | undefined) => {
    if (o) queue.push(o);
  };
  push(ctx.trailerInfo.Root);
  push(ctx.trailerInfo.Info);
  while (queue.length) {
    const o = queue.pop()!;
    if (o instanceof PDFRef) {
      const key = o.toString();
      if (reached.has(key)) continue;
      reached.add(key);
      push(ctx.lookup(o));
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) push(v);
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) push(o.get(i));
    } else if (o instanceof PDFStream) {
      push(o.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!reached.has(ref.toString())) ctx.delete(ref);
  }
}

