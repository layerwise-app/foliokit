import { useEffect, useState } from 'react';
import { renderWorker } from '~/engine/client';

/** Rendered thumbnails as blob URLs, keyed by file, page, and width. */
const cache = new Map<string, string>();
const inflight = new Map<string, { promise: Promise<string>; users: number; abort: AbortController }>();

const BUCKETS = [160, 240, 320, 480, 640, 960, 1280, 1600];
export function widthBucket(px: number): number {
  return BUCKETS.find((b) => b >= px) ?? BUCKETS[BUCKETS.length - 1];
}

function request(docId: string, pageIndex: number, width: number): { key: string; promise: Promise<string>; release: () => void } {
  const key = `${docId}:${pageIndex}:${width}`;
  const cached = cache.get(key);
  if (cached) return { key, promise: Promise.resolve(cached), release: () => {} };
  let entry = inflight.get(key);
  if (!entry) {
    const abort = new AbortController();
    const op = width > 640 ? 'page' : 'thumb';
    const promise = renderWorker()
      .call<Blob>(op, { docId, pageIndex, width }, { signal: abort.signal })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        cache.set(key, url);
        return url;
      })
      .finally(() => inflight.delete(key));
    entry = { promise, users: 0, abort };
    inflight.set(key, entry);
  }
  entry.users++;
  const e = entry;
  return {
    key,
    promise: e.promise,
    release: () => {
      e.users--;
      // Nobody is waiting any more (scrolled away): drop it from the queue.
      if (e.users <= 0 && inflight.get(key) === e) e.abort.abort();
    }
  };
}

/** A page image once it is visible; null while rendering. */
export function usePageImage(docId: string | null, pageIndex: number, width: number, visible: boolean): string | null {
  const bucket = widthBucket(width);
  const key = docId ? `${docId}:${pageIndex}:${bucket}` : '';
  const [url, setUrl] = useState<string | null>(() => (key ? (cache.get(key) ?? null) : null));

  useEffect(() => {
    if (!docId) return;
    const hit = cache.get(key);
    if (hit) {
      setUrl(hit);
      return;
    }
    // Keep showing a smaller image while a larger one renders.
    const smaller = BUCKETS.filter((b) => b < bucket)
      .reverse()
      .map((b) => cache.get(`${docId}:${pageIndex}:${b}`))
      .find(Boolean);
    setUrl(smaller ?? null);
    if (!visible) return;
    let alive = true;
    const r = request(docId, pageIndex, bucket);
    r.promise.then((u) => alive && setUrl(u)).catch(() => {});
    return () => {
      alive = false;
      r.release();
    };
  }, [docId, pageIndex, bucket, key, visible]);

  return url;
}

/** Forgets a closed file's images. */
export function releaseDoc(docId: string) {
  for (const [key, url] of cache) {
    if (key.startsWith(`${docId}:`)) {
      URL.revokeObjectURL(url);
      cache.delete(key);
    }
  }
  renderWorker()
    .call('close', { docId })
    .catch(() => {});
}
