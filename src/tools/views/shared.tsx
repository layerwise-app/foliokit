import type { ReactNode } from 'react';
import { Button } from '~/components/kit/button';
import { FieldLabel, Segmented, TextInput } from '~/components/kit/fields';
import { config } from '~/foliokit.config';
import type { PageSpec, SourceInput } from '~/engine/pdf/assemble';
import { parsePageSelection } from '~/engine/pdf/ranges';
import { useModKey } from '~/workspace/ShortcutsDialog';
import { useTouchLayout } from '~/workspace/touch';
import { targetIds, useWorkspaceState, type SourceFile, type Workspace, type WorkspaceState } from '~/workspace/store';
import { formatBytes } from '~/workspace/use-job';

export function readyFiles(state: WorkspaceState): SourceFile[] {
  return state.files.filter((f) => f.status === 'ready');
}

export function sourceOf(file: SourceFile): SourceInput {
  return { name: file.name, bytes: file.bytes, password: file.password };
}

/** Turns the grid into the engine's sources and page list. */
export function assembleInput(state: WorkspaceState): { sources: SourceInput[]; pages: PageSpec[] } {
  const order: string[] = [];
  for (const p of state.pages) if (p.fileId && !order.includes(p.fileId)) order.push(p.fileId);
  const files = order.map((id) => state.files.find((f) => f.id === id)!).filter(Boolean);
  const index = new Map(files.map((f, i) => [f.id, i]));
  const pages: PageSpec[] = state.pages.map((p) =>
    p.blank
      ? { kind: 'blank', width: p.blank.width, height: p.blank.height, rotate: p.rotation }
      : { kind: 'page', source: index.get(p.fileId)!, index: p.index, rotate: p.rotation }
  );
  return { sources: files.map(sourceOf), pages };
}

/** Changes whenever a different file (or set of files) has its pages open. */
export function useFileKey(ws: Workspace): string {
  return useWorkspaceState(ws, (s) => [...new Set(s.pages.map((p) => p.fileId))].join(','));
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className='text-[12px] leading-[18px] text-ink-soft'>{children}</p>;
}

export function KeyHint() {
  const modKey = useModKey();
  const touch = useTouchLayout();
  if (touch) {
    return <Hint>Tap pages to select them. Press and hold a page, then drag to move it. The buttons under each page turn or remove it.</Hint>;
  }
  return (
    <Hint>
      Drag to reorder. Click, Shift-click, or {modKey}-click to select; <kbd className='kbd'>R</kbd> turns,{' '}
      <kbd className='kbd'>Delete</kbd> removes. Press <kbd className='kbd'>?</kbd> for every shortcut.
    </Hint>
  );
}

export type PageChoice = { mode: 'all' | 'range' | 'selected'; range: string };

/** Which pages a tool acts on: all, a typed range, or the grid selection. */
export function PageChooser({
  ws,
  value,
  onChange,
  label = 'Pages'
}: {
  ws: Workspace;
  value: PageChoice;
  onChange: (v: PageChoice) => void;
  label?: string;
}) {
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const selected = useWorkspaceState(ws, (s) => s.selected);
  const resolved = resolvePages(value, pages.length, pages.map((p) => p.id), selected);
  return (
    <div>
      <FieldLabel hint={resolved.error ? undefined : `${resolved.pages.length} of ${pages.length}`}>{label}</FieldLabel>
      <Segmented
        label={label}
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
        options={[
          { value: 'all', label: 'All' },
          { value: 'range', label: 'Range' },
          { value: 'selected', label: `Selected${selected.length ? ` (${selected.length})` : ''}` }
        ]}
      />
      {value.mode === 'range' ? (
        <div className='mt-2'>
          <TextInput
            aria-label='Page range'
            value={value.range}
            placeholder='e.g. 1-3, 5, 8-end'
            onChange={(e) => onChange({ ...value, range: e.target.value })}
            aria-invalid={!!resolved.error}
          />
          {resolved.error ? <p className='mt-1.5 text-[12px] text-[#8f1d0b]'>{resolved.error}</p> : null}
        </div>
      ) : null}
      {value.mode === 'selected' && selected.length === 0 ? (
        <p className='mt-2 text-[12px] text-ink-soft'>Click pages in the grid to select them.</p>
      ) : null}
    </div>
  );
}

export function resolvePages(choice: PageChoice, count: number, ids: string[], selected: string[]): { pages: number[]; error?: string } {
  if (choice.mode === 'all') return { pages: Array.from({ length: count }, (_, i) => i) };
  if (choice.mode === 'selected') {
    const pages = ids.map((id, i) => (selected.includes(id) ? i : -1)).filter((i) => i >= 0);
    return pages.length ? { pages } : { pages: [], error: 'Select pages in the grid first.' };
  }
  return parsePageSelection(choice.range, count);
}

export function SelectionActions({ ws, insertBlank }: { ws: Workspace; insertBlank?: boolean }) {
  const state = useWorkspaceState(ws, (s) => s);
  const touch = useTouchLayout();
  // On touch screens there's no visible keyboard focus, so act on the selection only.
  const ids = touch && !state.selected.length ? [] : targetIds(state);
  const count = state.selected.length;
  const total = state.pages.length;
  const allSelected = total > 0 && count === total;
  const key = (k: string) => (touch ? null : <kbd className='kbd ml-auto'>{k}</kbd>);
  return (
    <div>
      <p className='num mb-2 text-[12px] text-ink-soft'>
        {count ? `${count} selected` : ids.length && !touch ? '1 focused' : 'Nothing selected'} · {total} {total === 1 ? 'page' : 'pages'}
      </p>
      <div className='grid grid-cols-2 gap-1.5'>
        <Button size='sm' onClick={() => ws.rotatePages(ids, -90)} disabled={!ids.length}>
          Turn left {key('⇧R')}
        </Button>
        <Button size='sm' onClick={() => ws.rotatePages(ids, 90)} disabled={!ids.length}>
          Turn right {key('R')}
        </Button>
        <Button size='sm' onClick={() => ws.deletePages(ids)} disabled={!ids.length || ids.length >= state.pages.length}>
          Remove {key('Del')}
        </Button>
        {insertBlank ? (
          <Button
            size='sm'
            onClick={() => {
              const after = ids[ids.length - 1] ?? state.pages[state.pages.length - 1]?.id ?? null;
              const ref = state.pages.find((p) => p.id === after);
              const file = ref ? state.files.find((f) => f.id === ref.fileId) : undefined;
              const info = ref?.blank ?? (ref && file?.pages[ref.index]) ?? { width: 612, height: 792 };
              ws.insertBlank(after, { width: info.width, height: info.height });
            }}
          >
            Insert blank
          </Button>
        ) : (
          <Button size='sm' disabled={!total} onClick={() => (allSelected ? ws.clearSelection() : ws.selectAll())}>
            {allSelected ? 'Select none' : 'Select all'}
          </Button>
        )}
      </div>
    </div>
  );
}

export function FileList({ ws }: { ws: Workspace }) {
  const files = useWorkspaceState(ws, (s) => s.files);
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const ready = files.filter((f) => f.status === 'ready');
  const move = (id: string, delta: number) => {
    const order = ready.map((f) => f.id);
    const i = order.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    ws.sortFilesBy(order);
  };
  return (
    <ul className='-mx-1 space-y-0.5'>
      {ready.map((f, i) => {
        const count = pages.filter((p) => p.fileId === f.id).length;
        return (
          <li key={f.id} className='group flex items-center gap-2 rounded-[5px] px-1 py-1.5 hover:bg-ink/[0.04]'>
            <span aria-hidden className='h-7 w-[3px] shrink-0 rounded-full' style={{ background: config.colors.fileEdges[f.colorIndex % config.colors.fileEdges.length] }} />
            <div className='min-w-0 flex-1'>
              <p className='truncate text-[13px] font-medium' title={f.name}>
                {f.name}
              </p>
              <p className='num text-[11px] text-ink-soft'>
                {count} {count === 1 ? 'page' : 'pages'} · {formatBytes(f.size)}
              </p>
            </div>
            <div className='flex opacity-60 group-focus-within:opacity-100 group-hover:opacity-100'>
              <Button variant='ghost' size='icon-sm' aria-label={`Move ${f.name} up`} disabled={i === 0} onClick={() => move(f.id, -1)}>
                <svg viewBox='0 0 16 16' fill='none' stroke='currentColor' strokeWidth='1.5'>
                  <path d='M4 10l4-4 4 4' />
                </svg>
              </Button>
              <Button variant='ghost' size='icon-sm' aria-label={`Move ${f.name} down`} disabled={i === ready.length - 1} onClick={() => move(f.id, 1)}>
                <svg viewBox='0 0 16 16' fill='none' stroke='currentColor' strokeWidth='1.5'>
                  <path d='M4 6l4 4 4-4' />
                </svg>
              </Button>
              <Button variant='ghost' size='icon-sm' aria-label={`Remove ${f.name}`} onClick={() => ws.removeFile(f.id)}>
                <svg viewBox='0 0 16 16' fill='none' stroke='currentColor' strokeWidth='1.5'>
                  <path d='M4.5 4.5l7 7M11.5 4.5l-7 7' />
                </svg>
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function InspectorIntro({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className='border-b border-line px-5 pt-5 pb-4'>
      <h2 className='text-[15px] font-semibold tracking-[-0.02em]'>{title}</h2>
      <p className='mt-1 text-[13px] leading-5 text-ink-soft'>{children}</p>
    </div>
  );
}
