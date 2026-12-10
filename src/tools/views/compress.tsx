import { useEffect, useRef, useState } from 'react';
import { Section } from '~/components/kit/fields';
import { config, type CompressionLevelId } from '~/foliokit.config';
import { jobWorker } from '~/engine/client';
import type { CompressAnalysis } from '~/engine/pdf/compress';
import type { OutputFile } from '~/engine/pdf/context';
import { usePersistentState } from '~/lib/device-store';
import { cn } from '~/lib/utils';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { formatBytes } from '~/workspace/use-job';
import { InspectorIntro, readyFiles, sourceOf } from './shared';

const LEVELS = Object.keys(config.compression.levels) as CompressionLevelId[];

function saving(before: number, after: number) {
  return Math.max(0, Math.round((1 - after / before) * 100));
}

const savingLabel = (input: number, output: number) => (saving(input, output) > 0 ? `−${saving(input, output)}%` : 'no saving');

export const useCompress: ToolHook = ({ ws }) => {
  const files = useWorkspaceState(ws, (s) => s.files);
  const file = files.find((f) => f.status === 'ready');
  const [o, setO] = usePersistentState('compress', { level: config.compression.defaultLevel });
  const [analysis, setAnalysis] = useState<{ fileId: string; data?: CompressAnalysis; error?: string } | null>(null);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);

  // Measure the file once it opens, for live estimates.
  useEffect(() => {
    if (!file) {
      setAnalysis(null);
      return;
    }
    const abort = new AbortController();
    setAnalysis({ fileId: file.id });
    jobWorker()
      .call<CompressAnalysis>('compress-analyze', { source: sourceOf(file) }, { signal: abort.signal })
      .then((data) => setAnalysis({ fileId: file.id, data }))
      .catch((e: Error) => {
        if (!abort.signal.aborted) setAnalysis({ fileId: file.id, error: e.message });
      });
    return () => abort.abort();
  }, [file?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const data = analysis?.fileId === file?.id ? analysis?.data : undefined;
  const input = file?.size ?? 0;
  const estimate = data ? data.estimates[o.level] : null;

  return {
    capabilities: {},
    canvas: <PageGrid ws={ws} capabilities={{}} size={132} label='Pages' />,
    inspector: (
      <>
        <InspectorIntro title='Compress'>Text stays text. Only images are re-encoded, never past the level you pick.</InspectorIntro>
        <Section title='Estimated result'>
          <div className='flex items-baseline justify-between gap-3' aria-live='polite'>
            <p className='num text-[28px] leading-none tracking-[-0.03em]'>
              {estimate !== null ? <>≈ {formatBytes(estimate)}</> : <span className='text-ink-soft'>Measuring…</span>}
            </p>
            {estimate !== null ? (
              <p className={cn('num rounded-[4px] px-1.5 py-0.5 text-[14px]', saving(input, estimate) > 0 ? 'bg-ink text-paper' : 'bg-ink/10 text-ink')}>
                {savingLabel(input, estimate)}
              </p>
            ) : null}
          </div>
          {/* Each value stays on one line; the row wraps between them. */}
          <p className='num mt-2 text-[12px] text-ink-soft'>
            <span className='whitespace-nowrap'>from {formatBytes(input)}</span>
            {data ? (
              <>
                {' · '}
                <span className='whitespace-nowrap'>
                  {data.pageCount} {data.pageCount === 1 ? 'page' : 'pages'}
                </span>
                {' · '}
                <span className='whitespace-nowrap'>
                  {data.imageCount} {data.imageCount === 1 ? 'image' : 'images'} ({formatBytes(data.imageBytes)})
                </span>
              </>
            ) : null}
          </p>
          {analysis?.error ? <p className='mt-2 text-[12px] text-[#8f1d0b]'>{analysis.error}</p> : null}
        </Section>
        <Section title='Level'>
          <div
            role='radiogroup'
            aria-label='Compression level'
            className='space-y-1.5'
            onKeyDown={(e) => {
              const i = LEVELS.indexOf(o.level);
              const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              const next = (i + d + LEVELS.length) % LEVELS.length;
              setO({ level: LEVELS[next] });
              radios.current[next]?.focus();
            }}
          >
            {LEVELS.map((id, i) => {
              const level = config.compression.levels[id];
              const est = data?.estimates[id];
              const active = o.level === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    radios.current[i] = el;
                  }}
                  type='button'
                  role='radio'
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setO({ level: id })}
                  className={cn(
                    'w-full rounded-[6px] px-3 py-2.5 text-left transition-shadow',
                    active ? 'shadow-[inset_0_0_0_1.5px_var(--fk-ink)]' : 'shadow-[inset_0_0_0_1px_var(--fk-line)] hover:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--fk-line)_50%,var(--fk-ink))]'
                  )}
                >
                  <span className='flex items-baseline justify-between gap-2'>
                    <span className='flex items-center gap-2 text-[14px] font-semibold'>
                      <span aria-hidden className={cn('grid size-3.5 place-items-center rounded-full', active ? 'bg-ink' : 'shadow-[inset_0_0_0_1px_var(--fk-ink-soft)]')}>
                        {active ? <span className='size-1.5 rounded-full bg-paper' /> : null}
                      </span>
                      {level.label}
                    </span>
                    <span className='num text-[12px] text-ink-soft'>
                      {est !== undefined ? `${formatBytes(est)} · ${savingLabel(input, est)}` : '…'}
                    </span>
                  </span>
                  <span className='mt-1 block pl-[22px] text-[12px] leading-[17px] text-ink-soft'>{level.summary}</span>
                </button>
              );
            })}
          </div>
        </Section>
      </>
    ),
    footnote: data && estimate !== null && estimate >= input ? 'No saving looks possible at this level; you’ll get the original back.' : undefined,
    action: {
      label: 'Compress PDF',
      busyLabel: 'Compressing',
      run: async ({ signal, onProgress }) => {
        const f = readyFiles(ws.getState())[0];
        const r = await jobWorker().call<{ files: OutputFile[]; noSaving: boolean; imagesRecoded: number }>(
          'compress',
          { source: sourceOf(f), level: o.level },
          { signal, onProgress }
        );
        const after = r.files[0].bytes.length;
        return {
          files: r.files,
          sizes: { before: f.size, after, noSaving: r.noSaving },
          facts: [`${config.compression.levels[o.level].label}`, ...(r.imagesRecoded ? [`${r.imagesRecoded} images re-encoded`] : [])]
        };
      }
    }
  };
};
