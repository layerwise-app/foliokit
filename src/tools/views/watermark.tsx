import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '~/components/kit/button';
import { Checkbox, FieldLabel, Section, Segmented, Slider, TextInput } from '~/components/kit/fields';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import { watermarkCenters, type WatermarkOptions, type WatermarkPosition } from '~/engine/pdf/layout';
import { usePersistentState } from '~/lib/device-store';
import { cn } from '~/lib/utils';
import { PageGrid } from '~/workspace/PageGrid';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { InspectorIntro, PageChooser, readyFiles, resolvePages, sourceOf, useFileKey, type PageChoice } from './shared';
import { PositionPicker } from './page-numbers';

const COLORS = [
  { value: '#6b6b66', label: 'Gray' },
  { value: '#111110', label: 'Black' },
  { value: '#c0392b', label: 'Red' },
  { value: '#1f4fbf', label: 'Blue' }
];

const POSITIONS: { value: WatermarkPosition; label: string }[] = [
  { value: 'tl', label: 'Top left' },
  { value: 'tc', label: 'Top center' },
  { value: 'tr', label: 'Top right' },
  { value: 'ml', label: 'Middle left' },
  { value: 'mc', label: 'Center' },
  { value: 'mr', label: 'Middle right' },
  { value: 'bl', label: 'Bottom left' },
  { value: 'bc', label: 'Bottom center' },
  { value: 'br', label: 'Bottom right' }
];

type Options = Omit<WatermarkOptions, 'image' | 'pages'> & { choice: PageChoice };

let measureCtx: CanvasRenderingContext2D | null = null;
/** Text width in points for Helvetica Bold at `size`, to match the output. */
function textWidth(text: string, size: number) {
  if (typeof document === 'undefined') return text.length * size * 0.6;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.6;
  measureCtx.font = `bold ${size}px Helvetica, Arial, sans-serif`;
  return measureCtx.measureText(text).width;
}

type WatermarkImage = { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg'; url: string; width: number; height: number; name: string };

export const useWatermark: ToolHook = ({ ws }) => {
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const files = useWorkspaceState(ws, (s) => s.files);
  const selected = useWorkspaceState(ws, (s) => s.selected);
  const [o, setO] = usePersistentState<Options>('watermark', {
    kind: 'text',
    text: 'DRAFT',
    fontSize: 64,
    color: '#c0392b',
    imageScale: 0.4,
    opacity: 0.25,
    angle: 45,
    position: 'mc',
    tiled: false,
    choice: { mode: 'all', range: '' }
  }, { remember: ['kind', 'text', 'fontSize', 'color', 'imageScale', 'opacity', 'angle', 'position', 'tiled'], resetKey: useFileKey(ws) });
  const [image, setImage] = useState<WatermarkImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const file = files.find((f) => f.status === 'ready');
  const chosen = resolvePages(o.choice, pages.length, pages.map((p) => p.id), selected);
  const targets = useMemo(() => new Set(chosen.pages), [chosen.pages]);

  useEffect(() => () => {
    if (image) URL.revokeObjectURL(image.url);
  }, [image]);

  const pickImage = async (f: File) => {
    setImageError(null);
    try {
      const prepared = await jobWorker().call<{ kind: 'jpeg' | 'png'; bytes: Uint8Array; width: number; height: number }>('prepare-image', {
        name: f.name,
        type: f.type,
        bytes: new Uint8Array(await f.arrayBuffer())
      });
      const mime = prepared.kind === 'png' ? 'image/png' : 'image/jpeg';
      setImage({
        bytes: prepared.bytes,
        mime,
        url: URL.createObjectURL(new Blob([prepared.bytes as BlobPart], { type: mime })),
        width: prepared.width,
        height: prepared.height,
        name: f.name
      });
    } catch (e) {
      setImageError((e as Error).message);
    }
  };

  const textW = textWidth(o.text || ' ', o.fontSize);
  const capH = o.fontSize * 0.72;

  const overlay = (pageIndex: number, i: number) => {
    const info = file?.pages[pageIndex];
    if (!info || !targets.has(i)) return null;
    const W = info.width;
    const H = info.height;
    let itemW = textW;
    let itemH = capH;
    if (o.kind === 'image') {
      if (!image) return null;
      itemW = W * o.imageScale;
      itemH = itemW * (image.height / image.width);
    }
    const centers = watermarkCenters(W, H, itemW, itemH, o);
    return (
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio='none' className='absolute inset-0 size-full' opacity={o.opacity}>
        {centers.map((c, k) =>
          o.kind === 'text' ? (
            <text
              key={k}
              x={c.x}
              y={H - c.y + capH / 2}
              fontSize={o.fontSize}
              fontWeight='700'
              fontFamily='Helvetica, Arial, sans-serif'
              fill={o.color}
              textAnchor='middle'
              transform={`rotate(${-o.angle} ${c.x} ${H - c.y})`}
            >
              {o.text}
            </text>
          ) : (
            <image
              key={k}
              href={image!.url}
              x={c.x - itemW / 2}
              y={H - c.y - itemH / 2}
              width={itemW}
              height={itemH}
              preserveAspectRatio='none'
              transform={`rotate(${-o.angle} ${c.x} ${H - c.y})`}
            />
          )
        )}
      </svg>
    );
  };

  const missing = o.kind === 'text' ? (!o.text.trim() ? 'Type the watermark text.' : undefined) : !image ? 'Choose an image for the watermark.' : undefined;

  return {
    capabilities: { select: true },
    canvas: (
      <PageGrid
        ws={ws}
        capabilities={{ select: true }}
        label='Pages'
        overlay={(page, i) => overlay(page.index, i)}
      />
    ),
    inspector: (
      <>
        <InspectorIntro title='Watermark'>Drawn into the page like printed ink. Every thumbnail shows exactly where it lands.</InspectorIntro>
        <Section title='Stamp'>
          <Segmented
            label='Watermark type'
            value={o.kind}
            onChange={(kind) => setO({ ...o, kind })}
            options={[
              { value: 'text', label: 'Text' },
              { value: 'image', label: 'Image' }
            ]}
          />
          {o.kind === 'text' ? (
            <div className='mt-4 space-y-4'>
              <div>
                <FieldLabel htmlFor='wm-text'>Text</FieldLabel>
                <TextInput id='wm-text' value={o.text} maxLength={80} onChange={(e) => setO({ ...o, text: e.target.value })} />
              </div>
              <div>
                <FieldLabel htmlFor='wm-size' hint={`${o.fontSize} pt`}>
                  Size
                </FieldLabel>
                <Slider id='wm-size' min={12} max={160} value={o.fontSize} onChange={(e) => setO({ ...o, fontSize: Number(e.target.value) })} />
              </div>
              <div>
                <FieldLabel>Color</FieldLabel>
                <div role='radiogroup' aria-label='Color' className='flex gap-2'>
                  {COLORS.map((c) => (
                    <button
                      key={c.value}
                      type='button'
                      role='radio'
                      aria-checked={o.color === c.value}
                      aria-label={c.label}
                      title={c.label}
                      onClick={() => setO({ ...o, color: c.value })}
                      className={cn(
                        'size-7 rounded-full ring-offset-2 ring-offset-paper',
                        o.color === c.value ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:ring-ink/40'
                      )}
                      style={{ background: c.value }}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className='mt-4 space-y-4'>
              <input
                ref={imageInput}
                type='file'
                accept='image/png,image/jpeg,image/webp'
                className='sr-only'
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void pickImage(f);
                }}
              />
              <div className='flex items-center gap-3'>
                <Button size='sm' onClick={() => imageInput.current?.click()}>
                  {image ? 'Change image' : 'Choose image'}
                </Button>
                {image ? <span className='min-w-0 truncate text-[12px] text-ink-soft'>{image.name}</span> : null}
              </div>
              {imageError ? <p className='text-[12px] text-[#8f1d0b]'>{imageError}</p> : null}
              <div>
                <FieldLabel htmlFor='wm-scale' hint={`${Math.round(o.imageScale * 100)}% of width`}>
                  Size
                </FieldLabel>
                <Slider id='wm-scale' min={5} max={100} value={Math.round(o.imageScale * 100)} onChange={(e) => setO({ ...o, imageScale: Number(e.target.value) / 100 })} />
              </div>
            </div>
          )}
        </Section>
        <Section title='Look'>
          <FieldLabel htmlFor='wm-opacity' hint={`${Math.round(o.opacity * 100)}%`}>
            Opacity
          </FieldLabel>
          <Slider id='wm-opacity' min={5} max={100} value={Math.round(o.opacity * 100)} onChange={(e) => setO({ ...o, opacity: Number(e.target.value) / 100 })} />
          <div className='mt-4'>
            <FieldLabel htmlFor='wm-angle' hint={`${o.angle}°`}>
              Angle
            </FieldLabel>
            <Slider id='wm-angle' min={-90} max={90} step={5} value={o.angle} onChange={(e) => setO({ ...o, angle: Number(e.target.value) })} />
          </div>
          <div className='mt-4 flex items-start gap-5'>
            <div className={cn(o.tiled && 'pointer-events-none opacity-40')}>
              <PositionPicker label='Position' rows={3} value={o.position} onChange={(position) => setO({ ...o, position })} options={POSITIONS} />
            </div>
            <div className='pt-1'>
              <Checkbox label='Tile across the page' checked={o.tiled} onChange={(e) => setO({ ...o, tiled: e.target.checked })} />
            </div>
          </div>
        </Section>
        <Section title='Pages'>
          <PageChooser ws={ws} value={o.choice} onChange={(choice) => setO({ ...o, choice })} label='Apply to' />
        </Section>
      </>
    ),
    action: {
      label: 'Apply watermark',
      busyLabel: 'Stamping',
      disabledReason: missing ?? chosen.error,
      run: async ({ signal, onProgress }) => {
        const f = readyFiles(ws.getState())[0];
        const { choice: _choice, ...rest } = o;
        void _choice;
        const options: WatermarkOptions = {
          ...rest,
          pages: chosen.pages,
          image: o.kind === 'image' && image ? { bytes: image.bytes, mime: image.mime } : undefined
        };
        const r = await jobWorker().call<{ files: OutputFile[] }>('watermark', { source: sourceOf(f), options }, { signal, onProgress });
        return { files: r.files, facts: [`${chosen.pages.length} ${chosen.pages.length === 1 ? 'page' : 'pages'} stamped`] };
      }
    }
  };
};
