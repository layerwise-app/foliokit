import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFObject
} from '@cantoo/pdf-lib';

/** A bookmark, pointing at a page by its object reference. */
export type OutlineItem = {
  title: string;
  page: PDFRef | null;
  children: OutlineItem[];
};

const N = (name: string) => PDFName.of(name);

function decodeText(obj: PDFObject | undefined): string {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    return obj.decodeText();
  }
  return '';
}

/** Looks a key up in a name tree (/Kids and /Names arrays). */
function lookupNameTree(
  doc: PDFDocument,
  node: PDFDict | undefined,
  key: string,
  depth = 0
): PDFObject | undefined {
  if (!node || depth > 32) return undefined;
  const names = node.lookup(N('Names'));
  if (names instanceof PDFArray) {
    for (let i = 0; i + 1 < names.size(); i += 2) {
      if (decodeText(names.lookup(i)) === key) return names.lookup(i + 1);
    }
  }
  const kids = node.lookup(N('Kids'));
  if (kids instanceof PDFArray) {
    for (let i = 0; i < kids.size(); i++) {
      const kid = kids.lookup(i);
      if (kid instanceof PDFDict) {
        const found = lookupNameTree(doc, kid, key, depth + 1);
        if (found) return found;
      }
    }
  }
  return undefined;
}

function resolveDestination(
  doc: PDFDocument,
  dest: PDFObject | undefined
): PDFRef | null {
  if (!dest) return null;
  const ctx = doc.context;
  let resolved: PDFObject | undefined = dest instanceof PDFRef ? ctx.lookup(dest) : dest;

  if (resolved instanceof PDFName || resolved instanceof PDFString || resolved instanceof PDFHexString) {
    const key = resolved instanceof PDFName ? resolved.decodeText() : resolved.decodeText();
    const catalog = doc.catalog;
    const oldDests = catalog.lookup(N('Dests'));
    let target: PDFObject | undefined;
    if (oldDests instanceof PDFDict) target = oldDests.lookup(N(key));
    if (!target) {
      const names = catalog.lookup(N('Names'));
      if (names instanceof PDFDict) {
        const tree = names.lookup(N('Dests'));
        if (tree instanceof PDFDict) target = lookupNameTree(doc, tree, key);
      }
    }
    resolved = target instanceof PDFRef ? ctx.lookup(target) : target;
  }
  if (resolved instanceof PDFDict) {
    const d = resolved.lookup(N('D'));
    resolved = d;
  }
  if (resolved instanceof PDFArray && resolved.size() > 0) {
    const first = resolved.get(0);
    if (first instanceof PDFRef) return first;
  }
  return null;
}

/** Reads a document's bookmarks. Returns [] when it has none. */
export function readOutline(doc: PDFDocument): OutlineItem[] {
  const outlines = doc.catalog.lookup(N('Outlines'));
  if (!(outlines instanceof PDFDict)) return [];
  const seen = new Set<PDFDict>();

  const readLevel = (first: PDFObject | undefined, depth: number): OutlineItem[] => {
    const items: OutlineItem[] = [];
    let node = first instanceof PDFRef ? doc.context.lookup(first) : first;
    let guard = 0;
    while (node instanceof PDFDict && !seen.has(node) && guard++ < 10000) {
      seen.add(node);
      let page = resolveDestination(doc, node.get(N('Dest')));
      if (!page) {
        const action = node.lookup(N('A'));
        if (action instanceof PDFDict && action.lookup(N('S')) === N('GoTo')) {
          page = resolveDestination(doc, action.get(N('D')));
        }
      }
      items.push({
        title: decodeText(node.lookup(N('Title'))) || 'Untitled',
        page,
        children: depth < 16 ? readLevel(node.get(N('First')), depth + 1) : []
      });
      const next = node.get(N('Next'));
      node = next instanceof PDFRef ? doc.context.lookup(next) : undefined;
    }
    return items;
  };

  return readLevel(outlines.get(N('First')), 0);
}

/**
 * Keeps items whose page passes `mapPage` (returning the page in the new
 * document). Items without a page keep their children, lifted up a level.
 */
export function remapOutline(
  items: OutlineItem[],
  mapPage: (ref: PDFRef) => PDFRef | null
): OutlineItem[] {
  const out: OutlineItem[] = [];
  for (const item of items) {
    const children = remapOutline(item.children, mapPage);
    const page = item.page ? mapPage(item.page) : null;
    if (page) out.push({ title: item.title, page, children });
    else out.push(...children);
  }
  return out;
}

/** Replaces the document's bookmarks with `items`. */
export function writeOutline(doc: PDFDocument, items: OutlineItem[]) {
  const ctx = doc.context;
  if (items.length === 0) {
    doc.catalog.delete(N('Outlines'));
    return;
  }
  const rootRef = ctx.nextRef();

  const writeLevel = (level: OutlineItem[], parent: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const refs = level.map(() => ctx.nextRef());
    let count = 0;
    level.forEach((item, i) => {
      const dict = ctx.obj({}) as PDFDict;
      dict.set(N('Title'), PDFHexString.fromText(item.title));
      dict.set(N('Parent'), parent);
      if (i > 0) dict.set(N('Prev'), refs[i - 1]);
      if (i < level.length - 1) dict.set(N('Next'), refs[i + 1]);
      if (item.page) {
        dict.set(N('Dest'), ctx.obj([item.page, N('XYZ'), PDFNull, PDFNull, PDFNull]));
      }
      count += 1;
      if (item.children.length > 0) {
        const sub = writeLevel(item.children, refs[i]);
        dict.set(N('First'), sub.first);
        dict.set(N('Last'), sub.last);
        // Negative count: children start collapsed.
        dict.set(N('Count'), PDFNumber.of(-sub.count));
      }
      ctx.assign(refs[i], dict);
    });
    return { first: refs[0], last: refs[refs.length - 1], count };
  };

  const top = writeLevel(items, rootRef);
  const root = ctx.obj({}) as PDFDict;
  root.set(N('Type'), N('Outlines'));
  root.set(N('First'), top.first);
  root.set(N('Last'), top.last);
  root.set(N('Count'), PDFNumber.of(top.count));
  ctx.assign(rootRef, root);
  doc.catalog.set(N('Outlines'), rootRef);
}
