/** Messages between the page and the engine workers. */

export type WorkerRequest = {
  id: number;
  op: string;
  args?: unknown;
};

export type WorkerResponse =
  | { id: number; kind: 'progress'; fraction: number; label?: string }
  | { id: number; kind: 'result'; value: unknown }
  | { id: number; kind: 'error'; error: SerializedError }
  /** A network request seen inside the worker (should never happen). */
  | { id: 0; kind: 'net'; entries: NetEntry[] }
  | { id: 0; kind: 'ready' };

export type SerializedError = {
  name: string;
  message: string;
  code?: string;
};

export type NetEntry = {
  url: string;
  /** Milliseconds since the epoch. */
  at: number;
  initiator: string;
};

export type PageInfo = {
  /** Size in points as displayed (after the page's own /Rotate). */
  width: number;
  height: number;
  /** The page's own /Rotate. */
  rotate: number;
};

export type OpenResult = {
  pageCount: number;
  pages: PageInfo[];
  title: string | null;
};

export function serializeError(error: unknown): SerializedError {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      code: (error as { code?: string }).code
    };
  }
  return { name: 'Error', message: String(error) };
}

/** Reports network requests made inside a worker to the page. */
export function watchWorkerNetwork(post: (msg: WorkerResponse) => void) {
  if (typeof PerformanceObserver === 'undefined') return;
  try {
    const observer = new PerformanceObserver((list) => {
      const entries = list.getEntries().map((e) => ({
        url: e.name,
        at: performance.timeOrigin + e.startTime,
        initiator: (e as PerformanceResourceTiming).initiatorType
      }));
      if (entries.length) post({ id: 0, kind: 'net', entries });
    });
    observer.observe({ type: 'resource', buffered: true });
  } catch {
    // Resource Timing isn't available in this worker.
  }
}
