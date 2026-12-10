import { Checkbox, Section } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { usePersistentState } from '~/lib/device-store';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { FileList, InspectorIntro, KeyHint, SelectionActions, assembleInput, readyFiles } from './shared';

export const useMerge: ToolHook = ({ ws }) => {
  const files = useWorkspaceState(ws, (s) => s.files);
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const [options, setOptions] = usePersistentState('merge', { bookmarks: true });
  const count = files.filter((f) => f.status === 'ready').length;
  const used = new Set(pages.map((p) => p.fileId)).size;

  return {
    capabilities: { reorder: true, rotate: true, remove: true, select: true },
    canvas: <PageGrid ws={ws} capabilities={{ reorder: true, rotate: true, remove: true, select: true }} label='Pages to merge' />,
    inspector: (
      <>
        <InspectorIntro title='Merge'>Pages are merged in grid order, top left to bottom right.</InspectorIntro>
        <Section title='Files'>
          <FileList ws={ws} />
        </Section>
        <Section title='Selected pages'>
          <SelectionActions ws={ws} />
        </Section>
        <Section title='Options'>
          <Checkbox
            label='Keep bookmarks, grouped by file'
            checked={options.bookmarks}
            onChange={(e) => setOptions({ ...options, bookmarks: e.target.checked })}
          />
        </Section>
        <Section>
          <KeyHint />
        </Section>
      </>
    ),
    action: {
      label: count >= 2 ? `Merge ${count} files` : 'Merge PDFs',
      busyLabel: 'Merging',
      disabledReason: count < 2 ? 'Add at least two PDFs to merge.' : used < 2 ? 'Keep pages from at least two files.' : undefined,
      run: async ({ signal, onProgress }) => {
        const state = ws.getState();
        const { sources, pages: specs } = assembleInput(state);
        const first = readyFiles(state)[0]?.name.replace(/\.pdf$/i, '') ?? 'merged';
        const r = await jobWorker().call<{ files: OutputFile[] }>(
          'assemble',
          { sources, pages: specs, options: { bookmarks: options.bookmarks }, outputName: `${first}-merged.pdf` },
          { signal, onProgress }
        );
        return { files: r.files, facts: [`${sources.length} files merged`] };
      }
    }
  };
};
