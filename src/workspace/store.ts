import { useSyncExternalStore } from 'react';
import type { PageInfo } from '~/engine/protocol';

/** A file the visitor opened. Bytes stay in memory only. */
export type SourceFile = {
  id: string;
  name: string;
  size: number;
  kind: 'pdf' | 'image';
  bytes: Uint8Array;
  /** Kept in memory for encrypted PDFs; never stored. */
  password?: string;
  colorIndex: number;
  status: 'opening' | 'ready' | 'locked' | 'error';
  error?: string;
  /** PDFs: page sizes as displayed. Images: one entry, in pixels. */
  pages: PageInfo[];
  /** Images only: normalized bytes and a preview. */
  image?: { kind: 'jpeg' | 'png'; bytes: Uint8Array; width: number; height: number; thumbUrl: string };
};

export type PageItem = {
  id: string;
  fileId: string;
  index: number;
  /** Extra clockwise turn in degrees; kept unwrapped so animations go the short way. */
  rotation: number;
  blank?: { width: number; height: number };
};

type Snapshot = { files: SourceFile[]; pages: PageItem[] };

export type WorkspaceState = {
  files: SourceFile[];
  pages: PageItem[];
  selected: string[];
  anchor: string | null;
  focused: string | null;
  past: Snapshot[];
  future: Snapshot[];
};

const empty: WorkspaceState = { files: [], pages: [], selected: [], anchor: null, focused: null, past: [], future: [] };

let counter = 0;
export const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function createWorkspace() {
  let state: WorkspaceState = empty;
  const listeners = new Set<() => void>();
  const set = (next: Partial<WorkspaceState>) => {
    state = { ...state, ...next };
    for (const l of listeners) l();
  };
  /** Records the current pages for undo, then applies a change. */
  const commit = (next: Partial<WorkspaceState>) => {
    set({
      past: [...state.past.slice(-99), { files: state.files, pages: state.pages }],
      future: [],
      ...next
    });
  };
  const keepExisting = (ids: string[], pages: PageItem[]) => ids.filter((id) => pages.some((p) => p.id === id));

  const api = {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset() {
      set({ ...empty });
    },

    addFile(file: SourceFile) {
      set({ files: [...state.files, file] });
    },

    updateFile(id: string, patch: Partial<SourceFile>) {
      set({ files: state.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
    },

    /** Adds a ready file's pages to the end of the grid (undoable). */
    addPages(fileId: string, count: number) {
      const pages = Array.from({ length: count }, (_, index) => ({ id: uid('p'), fileId, index, rotation: 0 }));
      // Keep file order: a file that opens late (say, after its password)
      // goes after the pages of the files listed before it.
      const order = state.files.findIndex((f) => f.id === fileId);
      const earlier = new Set(state.files.slice(0, Math.max(0, order)).map((f) => f.id));
      let at = 0;
      state.pages.forEach((p, i) => {
        if (earlier.has(p.fileId)) at = i + 1;
      });
      commit({ pages: [...state.pages.slice(0, at), ...pages, ...state.pages.slice(at)] });
    },

    removeFile(id: string) {
      const pages = state.pages.filter((p) => p.fileId !== id);
      commit({
        files: state.files.filter((f) => f.id !== id),
        pages,
        selected: keepExisting(state.selected, pages),
        focused: pages.some((p) => p.id === state.focused) ? state.focused : (pages[0]?.id ?? null)
      });
    },

    /** Moves `ids` (kept in grid order) so they start at `toIndex` of the remaining list. */
    movePages(ids: string[], toIndex: number) {
      const moving = state.pages.filter((p) => ids.includes(p.id));
      const rest = state.pages.filter((p) => !ids.includes(p.id));
      const at = Math.max(0, Math.min(rest.length, toIndex));
      const pages = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
      if (pages.every((p, i) => p.id === state.pages[i].id)) return;
      commit({ pages });
    },

    /** Moves the given pages one step (−1 back, +1 forward, or ±columns). */
    nudgePages(ids: string[], delta: number) {
      if (!ids.length) return;
      const indexes = state.pages.map((p, i) => (ids.includes(p.id) ? i : -1)).filter((i) => i >= 0);
      const first = indexes[0];
      const last = indexes[indexes.length - 1];
      if (delta < 0 && first + delta < 0) return;
      if (delta > 0 && last + delta >= state.pages.length) return;
      api.movePages(ids, first + delta);
    },

    rotatePages(ids: string[], degrees: number) {
      if (!ids.length) return;
      commit({ pages: state.pages.map((p) => (ids.includes(p.id) ? { ...p, rotation: p.rotation + degrees } : p)) });
    },

    deletePages(ids: string[]) {
      if (!ids.length) return;
      const firstIndex = state.pages.findIndex((p) => ids.includes(p.id));
      const pages = state.pages.filter((p) => !ids.includes(p.id));
      const focus = pages[Math.min(firstIndex, pages.length - 1)]?.id ?? null;
      commit({ pages, selected: [], anchor: null, focused: focus });
    },

    insertBlank(afterId: string | null, size: { width: number; height: number }) {
      const index = afterId ? state.pages.findIndex((p) => p.id === afterId) + 1 : state.pages.length;
      const blank: PageItem = { id: uid('b'), fileId: '', index: -1, rotation: 0, blank: size };
      const pages = [...state.pages.slice(0, index), blank, ...state.pages.slice(index)];
      commit({ pages, selected: [blank.id], anchor: blank.id, focused: blank.id });
    },

    sortFilesBy(order: string[]) {
      const rank = new Map(order.map((id, i) => [id, i]));
      const pages = [...state.pages].sort((a, b) => (rank.get(a.fileId) ?? 0) - (rank.get(b.fileId) ?? 0));
      commit({ pages, files: [...state.files].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)) });
    },

    // Selection ---------------------------------------------------------------

    focus(id: string | null) {
      set({ focused: id });
    },

    /** Click, Shift-click (range), and ⌘/Ctrl-click (toggle). */
    select(id: string, mode: 'single' | 'range' | 'toggle' = 'single') {
      if (mode === 'toggle') {
        const has = state.selected.includes(id);
        set({ selected: has ? state.selected.filter((s) => s !== id) : [...state.selected, id], anchor: id, focused: id });
        return;
      }
      if (mode === 'range' && state.anchor) {
        const a = state.pages.findIndex((p) => p.id === state.anchor);
        const b = state.pages.findIndex((p) => p.id === id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          set({ selected: state.pages.slice(lo, hi + 1).map((p) => p.id), focused: id });
          return;
        }
      }
      set({ selected: [id], anchor: id, focused: id });
    },

    selectAll() {
      set({ selected: state.pages.map((p) => p.id) });
    },

    clearSelection() {
      set({ selected: [], anchor: null });
    },

    // History -----------------------------------------------------------------

    undo() {
      const prev = state.past[state.past.length - 1];
      if (!prev) return;
      set({
        past: state.past.slice(0, -1),
        future: [{ files: state.files, pages: state.pages }, ...state.future],
        files: prev.files,
        pages: prev.pages,
        selected: keepExisting(state.selected, prev.pages)
      });
    },

    redo() {
      const next = state.future[0];
      if (!next) return;
      set({
        future: state.future.slice(1),
        past: [...state.past, { files: state.files, pages: state.pages }],
        files: next.files,
        pages: next.pages,
        selected: keepExisting(state.selected, next.pages)
      });
    }
  };
  return api;
}

export type Workspace = ReturnType<typeof createWorkspace>;

export function useWorkspaceState<T>(ws: Workspace, select: (s: WorkspaceState) => T): T {
  return useSyncExternalStore(
    ws.subscribe,
    () => select(ws.getState()),
    () => select(empty)
  );
}

/** Pages a command acts on: the selection, or else the focused page. */
export function targetIds(state: WorkspaceState): string[] {
  if (state.selected.length) return state.pages.filter((p) => state.selected.includes(p.id)).map((p) => p.id);
  return state.focused && state.pages.some((p) => p.id === state.focused) ? [state.focused] : [];
}
