import { useRef } from 'react';
import { Section } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState, type WorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { FileList, InspectorIntro, KeyHint, SelectionActions, assembleInput, readyFiles } from './shared';

/** What saving would change, compared with the files as they were opened. */
function describeChanges(state: WorkspaceState, openOrder: string[]): string | undefined {
  const ready = state.files.filter((f) => f.status === 'ready');
  const original = openOrder
    .map((id) => ready.find((f) => f.id === id))
    .filter((f): f is NonNullable<typeof f> => !!f)
    .flatMap((f) => f.pages.map((_, index) => `${f.id}:${index}`));
  const kept = state.pages.filter((p) => !p.blank).map((p) => `${p.fileId}:${p.index}`);
  const keptSet = new Set(kept);
  const removed = original.filter((k) => !keptSet.has(k)).length;
  const blanks = state.pages.filter((p) => p.blank).length;
  const turned = state.pages.filter((p) => ((p.rotation % 360) + 360) % 360 !== 0).length;
  const moved = original.filter((k) => keptSet.has(k)).some((k, i) => kept[i] !== k);
  const parts = [
    moved ? 'new order' : '',
    turned ? `${turned} ${turned === 1 ? 'page' : 'pages'} turned` : '',
    removed ? `${removed} removed` : '',
    blanks ? `${blanks} blank ${blanks === 1 ? 'page' : 'pages'} added` : ''
  ].filter(Boolean);
  return parts.length ? `Ready to save: ${parts.join(', ')}.` : undefined;
}

export const useOrganize: ToolHook = ({ ws }) => {
  const files = useWorkspaceState(ws, (s) => s.files);
  // Files in the order they were opened, to compare against.
  const openOrder = useRef<string[]>([]);
  for (const f of files) if (!openOrder.current.includes(f.id)) openOrder.current.push(f.id);
  const changes = useWorkspaceState(ws, (s) => describeChanges(s, openOrder.current));
  const caps = { reorder: true, rotate: true, remove: true, select: true };
  return {
    capabilities: { ...caps, insertBlank: true },
    canvas: <PageGrid ws={ws} capabilities={caps} label='Pages' />,
    inspector: (
      <>
        <InspectorIntro title='Organize'>Every change is saved at once when you select Save PDF.</InspectorIntro>
        <Section title='Selected pages'>
          <SelectionActions ws={ws} insertBlank />
        </Section>
        {files.length > 1 ? (
          <Section title='Files'>
            <FileList ws={ws} />
          </Section>
        ) : null}
        <Section>
          <KeyHint />
        </Section>
      </>
    ),
    footnote: changes,
    action: {
      label: 'Save PDF',
      busyLabel: 'Saving',
      run: async ({ signal, onProgress }) => {
        const state = ws.getState();
        const { sources, pages } = assembleInput(state);
        const blanksOnly = sources.length === 0;
        if (blanksOnly) throw new Error('Keep at least one page from your file.');
        const base = readyFiles(state)[0]?.name.replace(/\.pdf$/i, '') ?? 'organized';
        const r = await jobWorker().call<{ files: OutputFile[] }>(
          'assemble',
          { sources, pages, options: { bookmarks: true }, outputName: `${base}-organized.pdf` },
          { signal, onProgress }
        );
        return { files: r.files };
      }
    }
  };
};
