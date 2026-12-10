import { Section } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { FileList, InspectorIntro, KeyHint, SelectionActions, assembleInput, readyFiles } from './shared';

export const useOrganize: ToolHook = ({ ws }) => {
  const changes = useWorkspaceState(ws, (s) => s.past.length);
  const files = useWorkspaceState(ws, (s) => s.files);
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
    footnote: changes > 1 ? `${changes - files.length} changes ready to save.` : undefined,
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
