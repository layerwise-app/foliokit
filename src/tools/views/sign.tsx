import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '~/components/kit/button';
import { FieldLabel, Section, Select } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import type { Placement, SignatureAsset } from '~/engine/pdf/stamp';
import { deleteSignature, listSignatures, onSavedDataChange, saveSignature, usePersistentState, type SavedSignature } from '~/lib/device-store';
import { cn } from '~/lib/utils';
import { PageView } from '~/workspace/PageView';
import { uid, useWorkspaceState, type SourceFile } from '~/workspace/store';
import { usePageImage } from '~/workspace/thumbs';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { inkGrid, placeStamp, type InkGrid } from '../sign/free-space';
import { preloadSignatureFonts } from '../sign/signature-assets';
import { SignaturePad } from '../sign/SignaturePad';
import { Hint, InspectorIntro, readyFiles, sourceOf } from './shared';

type Placed = {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  role: 'signature' | 'initials' | 'date';
} & ({ kind: 'asset'; asset: SignatureAsset } | { kind: 'text'; text: string; color: string });

const DATE_FORMATS = {
  long: { label: 'December 10, 2026', options: { year: 'numeric', month: 'long', day: 'numeric' } as Intl.DateTimeFormatOptions, locale: 'en-US' },
  us: { label: '12/10/2026', options: { year: 'numeric', month: '2-digit', day: '2-digit' } as Intl.DateTimeFormatOptions, locale: 'en-US' },
  eu: { label: '10/12/2026', options: { year: 'numeric', month: '2-digit', day: '2-digit' } as Intl.DateTimeFormatOptions, locale: 'en-GB' },
  iso: { label: '2026-12-10', options: null, locale: 'iso' }
} as const;
type DateFormat = keyof typeof DATE_FORMATS;

export function formatDate(date: Date, format: DateFormat) {
  const f = DATE_FORMATS[format];
  if (!f.options) return date.toISOString().slice(0, 10);
  return new Intl.DateTimeFormat(f.locale, f.options).format(date);
}

let ctx2d: CanvasRenderingContext2D | null = null;
function helveticaWidth(text: string, size: number) {
  ctx2d ??= document.createElement('canvas').getContext('2d');
  if (!ctx2d) return text.length * size * 0.55;
  ctx2d.font = `${size}px Helvetica, Arial, sans-serif`;
  return ctx2d.measureText(text).width;
}

/** Draws a placed item at any size: vectors stay vectors on screen too. */
function PlacedArt({ item, pageW, pageH }: { item: Placed; pageW: number; pageH: number }) {
  const url = useMemo(
    () => (item.kind === 'asset' && item.asset.kind === 'image' ? URL.createObjectURL(new Blob([item.asset.bytes as BlobPart], { type: item.asset.mime })) : null),
    [item]
  );
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  if (item.kind === 'text') {
    const boxW = item.w * pageW;
    const boxH = item.h * pageH;
    let size = boxH * 0.72;
    const tw = helveticaWidth(item.text, size);
    if (tw > boxW) size *= boxW / tw;
    return (
      <svg viewBox={`0 0 ${boxW} ${boxH}`} className='absolute inset-0 size-full overflow-visible'>
        <text x={0} y={boxH / 2 + size * 0.35} fontSize={size} fontFamily='Helvetica, Arial, sans-serif' fill={item.color}>
          {item.text}
        </text>
      </svg>
    );
  }
  const a = item.asset;
  if (a.kind === 'path') {
    return (
      <svg viewBox={`0 0 ${a.width} ${a.height}`} preserveAspectRatio='xMidYMid meet' className='absolute inset-0 size-full'>
        <path d={a.d} fill={a.color} />
      </svg>
    );
  }
  return url ? <img src={url} alt='' draggable={false} className='absolute inset-0 size-full object-contain' /> : null;
}

function AssetPreview({ asset }: { asset: SignatureAsset }) {
  const url = useMemo(() => (asset.kind === 'image' ? URL.createObjectURL(new Blob([asset.bytes as BlobPart], { type: asset.mime })) : null), [asset]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  if (asset.kind === 'path')
    return (
      <svg viewBox={`0 0 ${asset.width} ${asset.height}`} className='h-full w-full' preserveAspectRatio='xMidYMid meet' aria-hidden>
        <path d={asset.d} fill={asset.color} />
      </svg>
    );
  return url ? <img src={url} alt='' className='h-full w-full object-contain' /> : null;
}

/** A placed item: drag to move, drag the corner to resize, keys too. */
function PlacementBox({
  item,
  selected,
  pageW,
  pageH,
  onSelect,
  onChange,
  onRemove
}: {
  item: Placed;
  selected: boolean;
  pageW: number;
  pageH: number;
  onSelect: () => void;
  onChange: (patch: Partial<Placed>) => void;
  onRemove: () => void;
}) {
  const drag = useRef<{ mode: 'move' | 'resize'; x: number; y: number; start: Placed; rect: DOMRect } | null>(null);
  const ratio = item.h / item.w;

  const begin = (mode: 'move' | 'resize') => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    // Mouse-down's default is blocked (no text selection), so focus by hand for keyboard use.
    (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-placement]')?.focus({ preventScroll: true });
    const page = (e.currentTarget as HTMLElement).closest('[data-page-stage]') as HTMLElement;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: item, rect: page.getBoundingClientRect() };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / d.rect.width;
    const dy = (e.clientY - d.y) / d.rect.height;
    if (d.mode === 'move') {
      onChange({ x: Math.min(1 - d.start.w, Math.max(0, d.start.x + dx)), y: Math.min(1 - d.start.h, Math.max(0, d.start.y + dy)) });
    } else {
      // Keep the shape: width follows the pointer, height keeps the ratio.
      const maxW = Math.min(1 - d.start.x, (1 - d.start.y) / ratio);
      const w = Math.min(maxW, Math.max(0.03, d.start.w + Math.max(dx, dy / ratio)));
      onChange({ w, h: w * ratio });
    }
  };
  const end = () => {
    drag.current = null;
  };

  const label = item.role === 'date' ? 'Date' : item.role === 'initials' ? 'Initials' : 'Signature';
  return (
    <div
      role='group'
      tabIndex={0}
      aria-label={`${label} on page ${item.pageIndex + 1}. Arrow keys move it, plus and minus resize it, Delete removes it.`}
      data-placement={item.role}
      className={cn(
        'absolute cursor-move touch-none select-none outline-offset-2',
        selected ? 'shadow-[0_0_0_1px_var(--fk-ink)]' : 'hover:shadow-[0_0_0_1px_rgb(17_17_16/0.35)]'
      )}
      style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.w * 100}%`, height: `${item.h * 100}%` }}
      onPointerDown={begin('move')}
      onMouseDown={(e) => e.preventDefault()}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onFocus={onSelect}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.02 : 0.004;
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (moves[e.key]) {
          e.preventDefault();
          e.stopPropagation();
          const [mx, my] = moves[e.key];
          onChange({ x: Math.min(1 - item.w, Math.max(0, item.x + mx)), y: Math.min(1 - item.h, Math.max(0, item.y + my)) });
        } else if (e.key === '+' || e.key === '=' || e.key === '-') {
          e.preventDefault();
          const w = Math.min(1 - item.x, Math.max(0.03, item.w * (e.key === '-' ? 0.92 : 1.08)));
          onChange({ w, h: w * ratio });
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          onRemove();
        }
      }}
    >
      <PlacedArt item={item} pageW={pageW} pageH={pageH} />
      {selected ? (
        <>
          <button
            type='button'
            aria-label={`Remove ${label.toLowerCase()}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onRemove}
            className='absolute -top-3 -right-3 grid size-6 place-items-center rounded-full bg-ink text-paper shadow-sm'
          >
            <svg viewBox='0 0 16 16' className='size-3' fill='none' stroke='currentColor' strokeWidth='2'>
              <path d='M4.5 4.5l7 7M11.5 4.5l-7 7' />
            </svg>
          </button>
          <span
            aria-hidden
            data-resize-handle
            onPointerDown={begin('resize')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            className='absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-[3px] border-2 border-paper bg-ink shadow-sm'
          />
        </>
      ) : null}
    </div>
  );
}

function PageStrip({ file, current, onPick, counts }: { file: SourceFile; current: number; onPick: (i: number) => void; counts: Map<number, number> }) {
  return (
    <ol aria-label='Pages' className='flex gap-3 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0'>
      {file.pages.map((info, i) => (
        <li key={i} className='shrink-0'>
          <StripPage file={file} index={i} info={info} active={i === current} count={counts.get(i) ?? 0} onPick={() => onPick(i)} />
        </li>
      ))}
    </ol>
  );
}

function StripPage({ file, index, info, active, count, onPick }: { file: SourceFile; index: number; info: { width: number; height: number }; active: boolean; count: number; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver((e) => setVisible(e.some((x) => x.isIntersecting)), { rootMargin: '300px' });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const url = usePageImage(file.id, index, 200, visible);
  return (
    <button ref={ref} type='button' onClick={onPick} aria-current={active ? 'page' : undefined} aria-label={`Page ${index + 1}${count ? `, ${count} placed` : ''}`} className='group block w-16 text-left lg:w-[88px]'>
      <span
        className={cn('sheet relative block w-full overflow-hidden rounded-[2px]', active && 'ring-2 ring-ink ring-offset-2 ring-offset-canvas')}
        style={{ aspectRatio: `${info.width} / ${info.height}` }}
      >
        {url ? <img src={url} alt='' className='absolute inset-0 size-full' /> : null}
        {count ? <span className='num absolute right-1 bottom-1 grid size-4 place-items-center rounded-full bg-signal text-[9px] text-ink'>{count}</span> : null}
      </span>
      <span className={cn('num mt-1 block text-[11px]', active ? 'text-ink' : 'text-ink-soft')}>{index + 1}</span>
    </button>
  );
}

export const useSign: ToolHook = ({ ws }) => {
  const files = useWorkspaceState(ws, (s) => s.files);
  const file = files.find((f) => f.status === 'ready');
  const [page, setPage] = useState(0);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pad, setPad] = useState<null | 'signature' | 'initials'>(null);
  const [saved, setSaved] = useState<SavedSignature[]>([]);
  const [session, setSession] = useState<SavedSignature[]>([]);
  const [o, setO] = usePersistentState<{ dateFormat: DateFormat }>('sign', { dateFormat: 'long' });

  useEffect(() => {
    preloadSignatureFonts();
    const load = () => listSignatures().then(setSaved);
    load();
    return onSavedDataChange(load);
  }, []);

  // A new file starts fresh.
  useEffect(() => {
    setPlaced([]);
    setPage(0);
    setSelectedId(null);
  }, [file?.id]);

  const info = file?.pages[page] ?? { width: 612, height: 792 };

  // Where the current page has text or art, so new stamps can avoid it.
  const pageImage = usePageImage(file?.id ?? null, page, 640, !!file);
  const ink = useRef<{ key: string; grid: Promise<InkGrid | null> } | null>(null);
  useEffect(() => {
    if (!pageImage || !file) return;
    ink.current = { key: `${file.id}:${page}`, grid: inkGrid(pageImage) };
  }, [pageImage, file?.id, page]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The current page's ink map, waiting briefly if it's still being read. */
  const pageInk = async (): Promise<InkGrid | null> => {
    if (ink.current?.key !== `${file?.id}:${page}`) return null;
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), 2000));
    return Promise.race([ink.current.grid, timeout]);
  };

  const place = async (role: Placed['role'], content: { kind: 'asset'; asset: SignatureAsset } | { kind: 'text'; text: string; color: string }) => {
    let w: number;
    let h: number;
    if (content.kind === 'asset') {
      w = role === 'initials' ? 0.11 : 0.3;
      h = w * (info.width / info.height) * (content.asset.height / content.asset.width);
      if (h > 0.25) {
        h = 0.25;
        w = h / ((info.width / info.height) * (content.asset.height / content.asset.width));
      }
    } else {
      const heightPt = 18;
      h = heightPt / info.height;
      w = (helveticaWidth(content.text, heightPt * 0.72) + 4) / info.width;
    }
    // Land in free space (away from text and other stamps), near the middle
    // of the part of the page that's on screen.
    let view = { top: 0, bottom: 1 };
    const stage = document.querySelector<HTMLElement>('[data-page-stage]');
    if (stage) {
      const r = stage.getBoundingClientRect();
      const bar = document.querySelector<HTMLElement>('[data-phone-bar]')?.getBoundingClientRect().height ?? 0;
      const top = Math.max(r.top, 0);
      const bottom = Math.min(r.bottom, window.innerHeight - Math.max(48, bar));
      if (bottom > top) view = { top: (top - r.top) / r.height, bottom: (bottom - r.top) / r.height };
    }
    const grid = await pageInk();
    const id = uid('s');
    const pageIndex = page;
    // Measured against the latest list, so quick repeated clicks don't stack.
    setPlaced((list) => {
      const taken = list.filter((p) => p.pageIndex === pageIndex).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }));
      const spot = placeStamp({ w, h }, { grid, taken, view });
      return [...list, { id, pageIndex, ...spot, role, ...content } as Placed];
    });
    setSelectedId(id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-placement-id="${id}"] > [role=group]`)?.focus());
  };

  const update = (id: string, patch: Partial<Placed>) => setPlaced((list) => list.map((p) => (p.id === id ? ({ ...p, ...patch } as Placed) : p)));
  const remove = (id: string) => {
    setPlaced((list) => list.filter((p) => p.id !== id));
    setSelectedId(null);
  };
  const counts = new Map<number, number>();
  for (const p of placed) counts.set(p.pageIndex, (counts.get(p.pageIndex) ?? 0) + 1);

  const library = (role: 'signature' | 'initials') => {
    const list = [...session.filter((s) => s.role === role && !saved.some((x) => x.id === s.id)), ...saved.filter((s) => s.role === role)];
    return (
      <div>
        {list.length ? (
          <ul className='grid grid-cols-1 gap-1.5'>
            {list.map((s) => (
              <li key={s.id} className='group relative'>
                <button
                  type='button'
                  onClick={() => place(role, { kind: 'asset', asset: s.asset })}
                  className='flex h-14 w-full items-center rounded-[6px] bg-[#fbfbf9] px-3 shadow-[inset_0_0_0_1px_var(--fk-line)] hover:shadow-[inset_0_0_0_1px_var(--fk-ink)]'
                  aria-label={`Place ${role === 'initials' ? 'these initials' : 'this signature'} on page ${page + 1}`}
                >
                  <span className='block h-10 w-full'>
                    <AssetPreview asset={s.asset} />
                  </span>
                </button>
                {saved.some((x) => x.id === s.id) ? (
                  <button
                    type='button'
                    onClick={() => deleteSignature(s.id)}
                    className='absolute top-1 right-1 rounded-[3px] px-1.5 py-0.5 text-[11px] text-ink-soft opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100'
                    aria-label={`Delete this saved ${role}`}
                  >
                    Delete
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <Button size='sm' className={cn('w-full', list.length && 'mt-2')} onClick={() => setPad(role)}>
          {role === 'initials' ? 'New initials' : 'New signature'}
        </Button>
      </div>
    );
  };

  const onPage = placed.filter((p) => p.pageIndex === page);

  return {
    capabilities: {},
    canvas: file ? (
      <div className='grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[96px_minmax(0,1fr)] lg:gap-8'>
        <div className='lg:sticky lg:top-0 lg:max-h-[calc(100dvh-12rem)] lg:overflow-auto lg:pr-1'>
          <PageStrip file={file} current={page} onPick={setPage} counts={counts} />
        </div>
        <div>
          <div className='mb-3 flex items-center justify-between gap-3 text-[12px] text-ink-soft'>
            <span className='num'>
              Page {page + 1} of {file.pages.length}
            </span>
            <span className='flex gap-1'>
              <Button variant='ghost' size='sm' disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                Previous
              </Button>
              <Button variant='ghost' size='sm' disabled={page >= file.pages.length - 1} onClick={() => setPage((p) => Math.min(file.pages.length - 1, p + 1))}>
                Next
              </Button>
            </span>
          </div>
          <div onPointerDown={() => setSelectedId(null)}>
            <PageView file={file} pageIndex={page} maxWidth={820} className='select-none'>
              {onPage.map((item) => (
                <div key={item.id} data-placement-id={item.id} className='contents'>
                  <PlacementBox
                    item={item}
                    selected={selectedId === item.id}
                    pageW={info.width}
                    pageH={info.height}
                    onSelect={() => setSelectedId(item.id)}
                    onChange={(patch) => update(item.id, patch)}
                    onRemove={() => remove(item.id)}
                  />
                </div>
              ))}
            </PageView>
          </div>
        </div>
      </div>
    ) : null,
    inspector: (
      <>
        <InspectorIntro title='Sign'>Pick a signature to place it on page {page + 1}. Drag to move it; drag the corner to resize.</InspectorIntro>
        <Section title='Signature'>{library('signature')}</Section>
        <Section title='Initials'>{library('initials')}</Section>
        <Section title='Date'>
          <FieldLabel htmlFor='sign-date'>Format</FieldLabel>
          <div className='flex gap-2'>
            <div className='flex-1'>
              <Select id='sign-date' value={o.dateFormat} onChange={(e) => setO({ dateFormat: e.target.value as DateFormat })}>
                {(Object.keys(DATE_FORMATS) as DateFormat[]).map((k) => (
                  <option key={k} value={k}>
                    {formatDate(new Date(), k)}
                  </option>
                ))}
              </Select>
            </div>
            <Button onClick={() => place('date', { kind: 'text', text: formatDate(new Date(), o.dateFormat), color: '#111110' })}>Place date</Button>
          </div>
        </Section>
        <Section>
          <Hint>
            {placed.length
              ? `${placed.length} placed on ${counts.size} ${counts.size === 1 ? 'page' : 'pages'}. Select one and press Delete to remove it.`
              : 'Signatures stay vector, so they print sharp at any size.'}
          </Hint>
        </Section>
        <SignaturePad
          open={pad !== null}
          role={pad ?? 'signature'}
          onOpenChange={(v) => !v && setPad(null)}
          onDone={async ({ asset, save }) => {
            const role = pad ?? 'signature';
            const record: SavedSignature = { id: uid('sig'), role, createdAt: Date.now(), asset };
            if (save) await saveSignature(record);
            else setSession((s) => [record, ...s]);
            place(role, { kind: 'asset', asset });
          }}
        />
      </>
    ),
    action: {
      label: 'Download signed PDF',
      busyLabel: 'Signing',
      disabledReason: placed.length ? undefined : 'Place a signature, initials, or date first.',
      run: async ({ signal, onProgress }) => {
        const f = readyFiles(ws.getState())[0];
        const placements: Placement[] = placed.map((p) =>
          p.kind === 'asset'
            ? { kind: 'asset', asset: p.asset, pageIndex: p.pageIndex, x: p.x, y: p.y, width: p.w, height: p.h }
            : { kind: 'text', text: p.text, color: p.color, pageIndex: p.pageIndex, x: p.x, y: p.y, width: p.w, height: p.h }
        );
        const r = await jobWorker().call<{ files: OutputFile[] }>('sign', { source: sourceOf(f), placements }, { signal, onProgress });
        return { files: r.files, facts: [`${placed.length} ${placed.length === 1 ? 'item' : 'items'} placed`] };
      }
    }
  };
};
