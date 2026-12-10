import { FieldLabel, Section, Segmented, TextInput } from '~/components/kit/fields';
import { config } from '~/foliokit.config';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { planSplit, type SplitMode } from '~/engine/pdf/ranges';
import { usePersistentState } from '~/lib/device-store';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { Hint, InspectorIntro, readyFiles, sourceOf, useFileKey } from './shared';

type Options = { mode: SplitMode['mode']; ranges: string; every: number };

export const useSplit: ToolHook = ({ ws }) => {
  const pages = useWorkspaceState(ws, (s) => s.pages);
  // Ranges belong to one file: each new file starts from a two-part split.
  const half = Math.max(1, Math.ceil(pages.length / 2));
  const suggested = pages.length <= 1 ? '1' : `${half === 1 ? '1' : `1-${half}`}, ${half + 1 === pages.length ? pages.length : `${half + 1}-end`}`;
  const [o, setO] = usePersistentState<Options>('split', { mode: 'ranges', ranges: suggested, every: 2 }, { remember: ['mode', 'every'], resetKey: useFileKey(ws) });
  const split: SplitMode = o.mode === 'ranges' ? { mode: 'ranges', ranges: o.ranges } : o.mode === 'every' ? { mode: 'every', every: o.every } : { mode: 'each' };
  const plan = planSplit(split, pages.length);
  const partOf = new Map<number, number>();
  plan.parts.forEach((part, n) => part.pages.forEach((p) => partOf.set(p, partOf.has(p) ? partOf.get(p)! : n)));
  const starts = new Set(plan.parts.map((p) => p.pages[0]));
  const edges = config.colors.fileEdges;

  return {
    capabilities: { select: false },
    canvas: (
      <PageGrid
        ws={ws}
        capabilities={{}}
        label='Pages'
        dimmed={(_, i) => !plan.error && !partOf.has(i)}
        marker={(_, i) =>
          !plan.error && starts.has(i) ? (
            <span className='num inline-flex items-center gap-1.5 rounded-[3px] bg-ink px-1.5 py-0.5 text-[10px] text-paper'>
              <span className='size-1.5 rounded-full' style={{ background: edges[(partOf.get(i) ?? 0) % edges.length] }} />
              File {(partOf.get(i) ?? 0) + 1}
            </span>
          ) : null
        }
        overlay={(_, i) =>
          !plan.error && partOf.has(i) ? (
            <span aria-hidden className='absolute inset-x-0 bottom-0 h-[3px]' style={{ background: edges[(partOf.get(i) ?? 0) % edges.length] }} />
          ) : null
        }
      />
    ),
    inspector: (
      <>
        <InspectorIntro title='Split'>The grid shows where each new file starts. Pages outside every range are left out.</InspectorIntro>
        <Section title='Split by'>
          <Segmented
            label='Split by'
            value={o.mode}
            onChange={(mode) => setO({ ...o, mode })}
            options={[
              { value: 'ranges', label: 'Ranges' },
              { value: 'every', label: 'Every N pages' },
              { value: 'each', label: 'Each page' }
            ]}
          />
          <div className='mt-4'>
            {o.mode === 'ranges' ? (
              <>
                <FieldLabel htmlFor='split-ranges'>Page ranges</FieldLabel>
                <TextInput
                  id='split-ranges'
                  value={o.ranges}
                  onChange={(e) => setO({ ...o, ranges: e.target.value })}
                  placeholder='1-3, 4, 7-end'
                  aria-invalid={!!plan.error}
                  aria-describedby='split-help'
                  spellCheck={false}
                />
                <p id='split-help' className={plan.error ? 'mt-1.5 text-[12px] text-[#8f1d0b]' : 'mt-1.5 text-[12px] text-ink-soft'}>
                  {plan.error ?? 'Commas separate files. “end” is the last page.'}
                </p>
              </>
            ) : o.mode === 'every' ? (
              <>
                <FieldLabel htmlFor='split-every'>Pages per file</FieldLabel>
                <TextInput
                  id='split-every'
                  type='number'
                  min={1}
                  max={Math.max(1, pages.length)}
                  value={o.every}
                  onChange={(e) => setO({ ...o, every: Math.max(1, Number(e.target.value) || 1) })}
                  className='num w-28'
                />
              </>
            ) : (
              <Hint>Every page becomes its own PDF.</Hint>
            )}
          </div>
        </Section>
        <Section title={`Result · ${plan.parts.length} ${plan.parts.length === 1 ? 'file' : 'files'}`}>
          <ol className='max-h-64 space-y-1 overflow-auto text-[13px]'>
            {plan.parts.slice(0, 200).map((part, n) => (
              <li key={n} className='flex items-center gap-2'>
                <span className='size-2 shrink-0 rounded-full' style={{ background: edges[n % edges.length] }} />
                <span className='num text-ink-soft'>{String(n + 1).padStart(2, '0')}</span>
                <span>{part.label.replace('-', '–')}</span>
                <span className='num ml-auto text-[12px] whitespace-nowrap text-ink-soft'>
                  {part.pages.length} {part.pages.length === 1 ? 'page' : 'pages'}
                </span>
              </li>
            ))}
          </ol>
          {plan.parts.length > 1 ? <div className='mt-3'><Hint>More than one file downloads as a ZIP.</Hint></div> : null}
        </Section>
      </>
    ),
    action: {
      label: plan.parts.length > 1 ? `Split into ${plan.parts.length} files` : 'Split PDF',
      busyLabel: 'Splitting',
      disabledReason: plan.error ? 'Fix the page ranges to continue.' : plan.parts.length === 0 ? 'Nothing to split.' : undefined,
      run: async ({ signal, onProgress }) => {
        const file = readyFiles(ws.getState())[0];
        const r = await jobWorker().call<{ files: OutputFile[]; count: number }>('split', { source: sourceOf(file), split }, { signal, onProgress });
        return { files: r.files, count: r.count > 1 ? r.count : undefined };
      }
    }
  };
};
