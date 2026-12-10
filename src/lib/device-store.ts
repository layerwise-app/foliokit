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
 * State that is remembered on this device. Starts at `initial`, then loads
 * the saved value; changes are written back after a short pause.
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const dirty = useRef(false);
  const initialRef = useRef(initial);

  useEffect(() => {
    let alive = true;
    const load = () =>
      getSetting<T>(key).then((saved) => {
        if (!alive) return;
        dirty.current = false;
        if (saved !== undefined) setValue({ ...(initialRef.current as object), ...(saved as object) } as T);
        else setValue(initialRef.current);
      });
    load();
    const off = onSavedDataChange(load);
    return () => {
      alive = false;
      off();
    };
  }, [key]);

  // Only the visitor's own changes are written, never the defaults.
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => setSetting(key, value), 250);
    return () => clearTimeout(t);
  }, [key, value]);

  const update = useCallback((next: SetStateAction<T>) => {
    dirty.current = true;
    setValue(next);
  }, []);

  return [value, update] as const;
}
