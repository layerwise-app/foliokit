/**
 * The only data Foliokit keeps: tool settings and the last few signatures,
 * in IndexedDB on this device. PDFs are never stored. "Clear saved data"
 * calls `clearSavedData()`.
 */
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { config } from '~/foliokit.config';
import type { SignatureAsset } from '~/engine/pdf/stamp';

const DB_NAME = 'foliokit';
const DB_VERSION = 1;
const SETTINGS = 'settings';
const SIGNATURES = 'signatures';

export type SavedSignature = {
  id: string;
  role: 'signature' | 'initials';
  createdAt: number;
  asset: SignatureAsset;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable'));
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const d = request.result;
      if (!d.objectStoreNames.contains(SETTINGS)) d.createObjectStore(SETTINGS);
      if (!d.objectStoreNames.contains(SIGNATURES)) d.createObjectStore(SIGNATURES, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = run(t.objectStore(store));
        t.oncomplete = () => resolve(req ? (req.result as T) : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  try {
    return await tx<T>(SETTINGS, 'readonly', (s) => s.get(key) as IDBRequest<T>);
  } catch {
    return undefined;
  }
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  try {
    await tx(SETTINGS, 'readwrite', (s) => {
      s.put(value, key);
    });
  } catch {
    // Private browsing can refuse storage; settings simply don't persist.
  }
}

export async function listSignatures(): Promise<SavedSignature[]> {
  try {
    const all = (await tx<SavedSignature[]>(SIGNATURES, 'readonly', (s) => s.getAll() as IDBRequest<SavedSignature[]>)) ?? [];
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

/** Saves a signature and keeps only the newest few of its role. */
export async function saveSignature(sig: SavedSignature): Promise<void> {
  try {
    await tx(SIGNATURES, 'readwrite', (s) => {
      s.put(sig);
    });
    const same = (await listSignatures()).filter((s) => s.role === sig.role);
    for (const old of same.slice(config.savedSignatures)) await deleteSignature(old.id);
  } catch {
    // Not saved; the signature still works for this session.
  }
  notify();
}

export async function deleteSignature(id: string): Promise<void> {
  try {
    await tx(SIGNATURES, 'readwrite', (s) => {
      s.delete(id);
    });
  } catch {
    // Already gone.
  }
  notify();
}

export type SavedDataSnapshot = { settings: [IDBValidKey, unknown][]; signatures: SavedSignature[] };

/** Everything saved, so "Clear saved data" can be undone. */
export async function snapshotSavedData(): Promise<SavedDataSnapshot> {
  try {
    const keys = (await tx<IDBValidKey[]>(SETTINGS, 'readonly', (s) => s.getAllKeys())) ?? [];
    const values = (await tx<unknown[]>(SETTINGS, 'readonly', (s) => s.getAll())) ?? [];
    return { settings: keys.map((k, i) => [k, values[i]]), signatures: await listSignatures() };
  } catch {
    return { settings: [], signatures: [] };
  }
}

export async function restoreSavedData(snapshot: SavedDataSnapshot): Promise<void> {
  try {
    await tx(SETTINGS, 'readwrite', (s) => {
      for (const [k, v] of snapshot.settings) s.put(v, k);
    });
    await tx(SIGNATURES, 'readwrite', (s) => {
      for (const sig of snapshot.signatures) s.put(sig);
    });
  } catch {
    // Storage refused; nothing to restore into.
  }
  notify();
}

export async function clearSavedData(): Promise<void> {
  try {
    await tx(SETTINGS, 'readwrite', (s) => {
      s.clear();
    });
    await tx(SIGNATURES, 'readwrite', (s) => {
      s.clear();
    });
  } catch {
    // Nothing stored.
  }
  notify();
}

// Components showing saved data refresh when it changes.
const listeners = new Set<() => void>();
function notify() {
  for (const l of listeners) l();
}
export function onSavedDataChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tool options that survive reloads, split in two:
 * - `remember`: style preferences (position, format, size, colour, dpi…),
 *   saved in IndexedDB and restored on every visit.
 * - everything else: file-specific values (ranges, pages to skip, start
 *   number…), never saved, and reset to `initial` whenever `resetKey` changes,
 *   which tools set to the open files.
 * Without `remember`, every field is a preference.
 */
export function usePersistentState<T extends object>(
  key: string,
  initial: T,
  options: { remember?: (keyof T)[]; resetKey?: string } = {}
) {
  const [value, setValue] = useState<T>(initial);
  const dirty = useRef(false);
  const initialRef = useRef(initial);
  initialRef.current = initial;
  const rememberRef = useRef(options.remember);
  rememberRef.current = options.remember;

  const pickRemembered = (from: Partial<T>): Partial<T> => {
    const keys = rememberRef.current;
    if (!keys) return from;
    const out: Partial<T> = {};
    for (const k of keys) if (k in from) out[k] = from[k];
    return out;
  };

  useEffect(() => {
    let alive = true;
    const load = () =>
      getSetting<Partial<T>>(key).then((saved) => {
        if (!alive) return;
        dirty.current = false;
        // Preferences come from the save (or the defaults, once cleared).
        // Older saves may hold file-specific fields; those are ignored, and
        // the current file's values are kept.
        setValue((v) => {
          const keys = rememberRef.current ?? (Object.keys(initialRef.current) as (keyof T)[]);
          const next = { ...v };
          for (const k of keys) next[k] = initialRef.current[k];
          return { ...next, ...(saved ? pickRemembered(saved) : {}) };
        });
      });
    load();
    const off = onSavedDataChange(load);
    return () => {
      alive = false;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // A new file (or set of files): file-specific fields start over.
  const lastReset = useRef(options.resetKey);
  useEffect(() => {
    if (options.resetKey === lastReset.current) return;
    lastReset.current = options.resetKey;
    const keys = rememberRef.current;
    if (!keys) return;
    setValue((v) => {
      const next = { ...v };
      for (const k of Object.keys(initialRef.current) as (keyof T)[]) if (!keys.includes(k)) next[k] = initialRef.current[k];
      return next;
    });
  }, [options.resetKey]);

  // Only the visitor's own changes are written, never the defaults.
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => setSetting(key, pickRemembered(value)), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);

  const update = useCallback((next: SetStateAction<T>) => {
    dirty.current = true;
    setValue(next);
  }, []);

  return [value, update] as const;
}
