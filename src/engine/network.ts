import type { NetEntry } from './protocol';

/**
 * Counts network requests with the Resource Timing API, on the page and in
 * the engine workers. The privacy strip shows how many happened since the
 * visitor opened a file; Foliokit loads everything it needs beforehand, so
 * the count stays at zero.
 */

const entries: NetEntry[] = [];
const listeners = new Set<() => void>();
let openedAt: number | null = null;
let started = false;
let snapshot: NetworkState = { openedAt: null, count: 0, requests: [] };

export type NetworkState = {
  openedAt: number | null;
  count: number;
  requests: NetEntry[];
};

function isNetwork(url: string) {
  return url.startsWith('http:') || url.startsWith('https:');
}

function update() {
  const requests = openedAt === null ? [] : entries.filter((e) => e.at >= openedAt!);
  snapshot = { openedAt, count: requests.length, requests };
  for (const listener of listeners) listener();
}

export function recordNetEntries(list: NetEntry[]) {
  const fresh = list.filter((e) => isNetwork(e.url));
  if (!fresh.length) return;
  entries.push(...fresh);
  update();
}

export function startNetworkMonitor() {
  if (started || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;
  started = true;
  try {
    performance.setResourceTimingBufferSize?.(2000);
    const observer = new PerformanceObserver((list) => {
      recordNetEntries(
        list.getEntries().map((e) => ({
          url: e.name,
          at: performance.timeOrigin + e.startTime,
          initiator: (e as PerformanceResourceTiming).initiatorType
        }))
      );
    });
    observer.observe({ type: 'resource', buffered: true });
  } catch {
    // Resource Timing unavailable; the strip shows a dash.
  }
}

/** Starts counting from now. Call when a file finishes opening. */
export function markFileOpened() {
  openedAt = performance.timeOrigin + performance.now();
  update();
}

export function clearFileOpened() {
  openedAt = null;
  update();
}

export function subscribeNetwork(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getNetworkState(): NetworkState {
  return snapshot;
}

const serverState: NetworkState = { openedAt: null, count: 0, requests: [] };
export function getServerNetworkState(): NetworkState {
  return serverState;
}
