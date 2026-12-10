import { FieldLabel, Section, Select, Slider, TextInput } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { numberMargin, pageNumberLabels, type NumberFormat, type NumberPosition, type PageNumberOptions } from '~/engine/pdf/layout';
import { parsePageSelection } from '~/engine/pdf/ranges';
import { usePersistentState } from '~/lib/device-store';
import { cn } from '~/lib/utils';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { InspectorIntro, readyFiles, sourceOf, useFileKey } from './shared';

const POSITIONS: { value: NumberPosition; label: string }[] = [
  { value: 'tl', label: 'Top left' },
  { value: 'tc', label: 'Top center' },
  { value: 'tr', label: 'Top right' },
  { value: 'bl', label: 'Bottom left' },
  { value: 'bc', label: 'Bottom center' },
  { value: 'br', label: 'Bottom right' }
];

/** Six spots on a little page; arrow keys move between them. */
export function PositionPicker<T extends string>({
  value,
  onChange,
  options,
  rows,
  label
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  rows: number;
  label: string;
}) {
  const index = options.findIndex((o) => o.value === value);
  return (
    <div
      role='radiogroup'
      aria-label={label}
      className='sheet grid aspect-[3/3.6] w-28 grid-cols-3 gap-1 rounded-[3px] p-2'
      style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
      onKeyDown={(e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 }[e.key];
        if (!d) return;
        e.preventDefault();
        const next = Math.max(0, Math.min(options.length - 1, index + d));
        onChange(options[next].value);
        (e.currentTarget.children[next] as HTMLElement)?.focus();
      }}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type='button'
            role='radio'
            aria-checked={active}
            aria-label={o.label}
            title={o.label}
            tabIndex={active || (index < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn('grid place-items-center rounded-[2px] hover:bg-ink/[0.06]', rows === 2 && (i < 3 ? 'items-start' : 'items-end'))}
          >
            <span className={cn('block rounded-[1px] transition-all', active ? 'h-1.5 w-4 bg-signal' : 'h-1 w-3 bg-ink/25')} />
          </button>
        );
      })}
    </div>
  );
}

export const usePageNumbers: ToolHook = ({ ws }) => {
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const files = useWorkspaceState(ws, (s) => s.files);
  const [o, setO] = usePersistentState<PageNumberOptions>('page-numbers', { position: 'bc', start: 1, format: 'n', fontSize: 11, skip: '' }, { remember: ['position', 'format', 'fontSize'], resetKey: useFileKey(ws) });
  const skipError = o.skip.trim() ? parsePageSelection(o.skip, pages.length).error : undefined;
  const labels = pageNumberLabels(pages.length, skipError ? { ...o, skip: '' } : o);
  const file = files.find((f) => f.status === 'ready');
  const margin = numberMargin(o.fontSize);

  return {
    capabilities: {},
    canvas: (
      <PageGrid
        ws={ws}
        capabilities={{}}
        label='Pages'
        overlay={(page, i) => {
          const info = file?.pages[page.index];
          const label = labels[i];
          if (!info || !label) return null;
          const [v, h] = o.position;
          const x = h === 'l' ? margin : h === 'r' ? info.width - margin : info.width / 2;
          const y = v === 'b' ? info.height - (margin - o.fontSize * 0.25) : margin + o.fontSize * 0.75;
          return (
            <svg viewBox={`0 0 ${info.width} ${info.height}`} preserveAspectRatio='none' className='absolute inset-0 size-full'>
              <rect
                x={(h === 'l' ? x : h === 'r' ? x - o.fontSize * label.length * 0.56 : x - (o.fontSize * label.length * 0.56) / 2) - 6}
                y={y - o.fontSize - 3}
                width={o.fontSize * label.length * 0.56 + 12}
                height={o.fontSize * 1.35 + 6}
                rx='3'
                fill='var(--fk-signal)'
                opacity='0.16'
              />
              <text
                x={x}
                y={y}
                fontSize={o.fontSize}
                fontFamily='Helvetica, Arial, sans-serif'
                fill='#111'
                textAnchor={h === 'l' ? 'start' : h === 'r' ? 'end' : 'middle'}
              >
                {label}
              </text>
            </svg>
          );
        }}
      />
    ),
    inspector: (
      <>
        <InspectorIntro title='Page numbers'>Positions follow each page as you see it, even when a page is turned.</InspectorIntro>
        <Section title='Position'>
          <div className='flex items-center gap-5'>
            <PositionPicker label='Position' rows={2} value={o.position} onChange={(position) => setO({ ...o, position })} options={POSITIONS} />
            <p className='text-[13px] text-ink-soft'>{POSITIONS.find((p) => p.value === o.position)?.label}</p>
          </div>
        </Section>
        <Section title='Numbering'>
          <div className='grid grid-cols-[6rem_1fr] gap-3'>
            <div>
              <FieldLabel htmlFor='pn-start'>Start at</FieldLabel>
              <TextInput
                id='pn-start'
                type='number'
                min={0}
                className='num'
                value={o.start}
                onChange={(e) => setO({ ...o, start: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
              />
            </div>
            <div>
              <FieldLabel htmlFor='pn-format'>Format</FieldLabel>
              <Select id='pn-format' value={o.format} onChange={(e) => setO({ ...o, format: e.target.value as NumberFormat })}>
                <option value='n'>1</option>
                <option value='page-n'>Page 1</option>
                <option value='n-of-total'>1 of {Math.max(1, labels.filter(Boolean).length + o.start - 1)}</option>
              </Select>
            </div>
          </div>
          <div className='mt-4'>
            <FieldLabel htmlFor='pn-size' hint={`${o.fontSize} pt`}>
              Font size
            </FieldLabel>
            <Slider id='pn-size' min={7} max={24} step={1} value={o.fontSize} onChange={(e) => setO({ ...o, fontSize: Number(e.target.value) })} />
          </div>
          <div className='mt-4'>
            <FieldLabel htmlFor='pn-skip'>Skip pages</FieldLabel>
            <TextInput
              id='pn-skip'
              value={o.skip}
              placeholder='e.g. 1 for the cover'
              onChange={(e) => setO({ ...o, skip: e.target.value })}
              aria-invalid={!!skipError}
              spellCheck={false}
            />
            <p className={cn('mt-1.5 text-[12px]', skipError ? 'text-[#8f1d0b]' : 'text-ink-soft')}>
              {skipError ?? 'Skipped pages get no number and aren’t counted.'}
            </p>
          </div>
        </Section>
      </>
    ),
    action: {
      label: 'Add page numbers',
      busyLabel: 'Numbering',
      disabledReason: skipError ? 'Fix the pages to skip.' : labels.every((l) => !l) ? 'Every page is skipped.' : undefined,
      run: async ({ signal, onProgress }) => {
        const f = readyFiles(ws.getState())[0];
        const r = await jobWorker().call<{ files: OutputFile[] }>('page-numbers', { source: sourceOf(f), options: o }, { signal, onProgress });
        return { files: r.files, facts: [`${labels.filter(Boolean).length} pages numbered`] };
      }
    }
  };
};
