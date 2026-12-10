import { FieldLabel, Section, Segmented } from '~/components/kit/fields';
import { renderWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { usePersistentState } from '~/lib/device-store';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { Hint, InspectorIntro, PageChooser, readyFiles, resolvePages, useFileKey, type PageChoice } from './shared';

type Options = { format: 'png' | 'jpeg'; dpi: '72' | '150' | '300'; pages: PageChoice };

export const usePdfToImages: ToolHook = ({ ws }) => {
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const selected = useWorkspaceState(ws, (s) => s.selected);
  const files = useWorkspaceState(ws, (s) => s.files);
  const [o, setO] = usePersistentState<Options>('pdf-to-images', { format: 'png', dpi: '150', pages: { mode: 'all', range: '' } }, { remember: ['format', 'dpi'], resetKey: useFileKey(ws) });
  const chosen = resolvePages(o.pages, pages.length, pages.map((p) => p.id), selected);
  const first = files.find((f) => f.status === 'ready')?.pages[chosen.pages[0] ?? 0];
  const scale = Number(o.dpi) / 72;
  return {
    capabilities: { select: true },
    canvas: <PageGrid ws={ws} capabilities={{ select: true }} label='Pages to export' dimmed={(_, i) => !chosen.error && !chosen.pages.includes(i)} />,
    inspector: (
      <>
        <InspectorIntro title='Export pages as images'>Each page becomes one image, rendered on this device.</InspectorIntro>
        <Section title='Format'>
          <Segmented
            label='Format'
            value={o.format}
            onChange={(format) => setO({ ...o, format })}
            options={[
              { value: 'png', label: 'PNG' },
              { value: 'jpeg', label: 'JPEG' }
            ]}
          />
          <div className='mt-2'>
            <Hint>{o.format === 'png' ? 'Lossless. Best for text and line art.' : 'Smaller files. Best for photos and scans.'}</Hint>
          </div>
        </Section>
        <Section title='Resolution'>
          <FieldLabel hint={first ? `${Math.round(first.width * scale)} × ${Math.round(first.height * scale)} px` : undefined}>Dots per inch</FieldLabel>
          <Segmented
            label='Resolution'
            value={o.dpi}
            onChange={(dpi) => setO({ ...o, dpi })}
            options={[
              { value: '72', label: '72' },
              { value: '150', label: '150' },
              { value: '300', label: '300' }
            ]}
          />
        </Section>
        <Section title='Which pages'>
          <PageChooser ws={ws} value={o.pages} onChange={(p) => setO({ ...o, pages: p })} />
        </Section>
      </>
    ),
    action: {
      label: chosen.pages.length > 1 ? `Export ${chosen.pages.length} images` : 'Export image',
      busyLabel: 'Rendering',
      disabledReason: chosen.error ?? (chosen.pages.length === 0 ? 'Choose at least one page.' : undefined),
      run: async ({ signal, onProgress }) => {
        const file = readyFiles(ws.getState())[0];
        const r = await renderWorker().call<{ files: OutputFile[]; count?: number }>(
          'export-images',
          { docId: file.id, pages: chosen.pages, dpi: Number(o.dpi), format: o.format, baseName: file.name.replace(/\.pdf$/i, '') },
          { signal, onProgress }
        );
        return { files: r.files, count: r.count, facts: [`${o.format.toUpperCase()} · ${o.dpi} dpi`] };
      }
    }
  };
};
