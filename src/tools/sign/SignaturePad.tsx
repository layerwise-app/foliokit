import { Dialog } from 'radix-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '~/components/kit/button';
import { Checkbox, Segmented, TextInput } from '~/components/kit/fields';
import { config } from '~/foliokit.config';
import type { SignatureAsset } from '~/engine/pdf/stamp';
import { cn } from '~/lib/utils';
import { imageToAsset, loadSignatureFont, outlineToPath, strokeOutline, strokesToAsset, textToAsset, type Stroke } from './signature-assets';

const INKS = [
  { value: '#14141a', label: 'Black ink' },
  { value: '#1b3a8f', label: 'Blue ink' }
];
const PEN = 3.4;

export type PadResult = { asset: SignatureAsset; save: boolean };

export function SignaturePad({
  open,
  onOpenChange,
  role,
  onDone
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: 'signature' | 'initials';
  onDone: (result: PadResult) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className='fixed inset-0 z-50 bg-ink/30' />
        <Dialog.Content
          aria-describedby={undefined}
          className='fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-auto rounded-t-[14px] bg-paper p-5 shadow-panel sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[600px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[12px] sm:p-6'
        >
          {/* Mounted per opening, so every pad starts empty. */}
          <PadBody role={role} onDone={onDone} onClose={() => onOpenChange(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PadBody({ role, onDone, onClose }: { role: 'signature' | 'initials'; onDone: (result: PadResult) => void; onClose: () => void }) {
  const [mode, setMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [ink, setInk] = useState(INKS[0].value);
  const [save, setSave] = useState(true);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [text, setText] = useState('');
  const [font, setFont] = useState<string>(config.fonts.signature[0].id);
  const [upload, setUpload] = useState<{ file: File; url: string } | null>(null);
  const [removeWhite, setRemoveWhite] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const noun = role === 'initials' ? 'initials' : 'signature';

  const ready = mode === 'draw' ? strokes.length > 0 : mode === 'type' ? text.trim().length > 0 : !!upload;

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      let asset: SignatureAsset | null = null;
      if (mode === 'draw') asset = strokesToAsset(strokes, PEN, ink);
      else if (mode === 'type') asset = await textToAsset(text, config.fonts.signature.find((f) => f.id === font)!, ink);
      else if (upload) asset = await imageToAsset(upload.file, removeWhite);
      if (!asset) throw new Error(`Add your ${noun} first.`);
      onDone({ asset, save });
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message !== 'encode' ? e.message : 'That image couldn’t be read. Try a PNG or JPEG.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <div className='flex items-baseline justify-between gap-4'>
      <Dialog.Title className='text-base font-semibold'>{role === 'initials' ? 'Your initials' : 'Your signature'}</Dialog.Title>
      <Dialog.Close className='rounded-[4px] px-1.5 text-[13px] text-ink-soft hover:text-ink'>Cancel</Dialog.Close>
    </div>
    <div className='mt-4 flex flex-wrap items-center justify-between gap-3'>
      <Segmented
        label='How to add it'
        value={mode}
        onChange={setMode}
        className='w-full sm:w-auto'
        options={[
          { value: 'draw', label: 'Draw' },
          { value: 'type', label: 'Type' },
          { value: 'upload', label: 'Image' }
        ]}
      />
      {mode !== 'upload' ? (
        <div role='radiogroup' aria-label='Ink color' className='flex items-center gap-2'>
          {INKS.map((c) => (
            <button
              key={c.value}
              type='button'
              role='radio'
              aria-checked={ink === c.value}
              aria-label={c.label}
              title={c.label}
              onClick={() => setInk(c.value)}
              className={cn('size-6 rounded-full ring-offset-2 ring-offset-paper', ink === c.value ? 'ring-2 ring-ink' : 'ring-1 ring-line')}
              style={{ background: c.value }}
            />
          ))}
        </div>
      ) : null}
    </div>

    <div className='mt-4'>
      {mode === 'draw' ? (
        <DrawArea strokes={strokes} onChange={setStrokes} ink={ink} role={role} />
      ) : mode === 'type' ? (
        <TypeArea text={text} onText={setText} font={font} onFont={setFont} ink={ink} role={role} />
      ) : (
        <UploadArea upload={upload} onUpload={setUpload} removeWhite={removeWhite} onRemoveWhite={setRemoveWhite} />
      )}
    </div>

    {error ? (
      <p role='alert' className='mt-3 text-[13px] text-[#8f1d0b]'>
        {error}
      </p>
    ) : null}

    <div className='mt-5 flex flex-wrap items-center justify-between gap-3'>
      <Checkbox label={`Remember on this device (last ${config.savedSignatures})`} checked={save} onChange={(e) => setSave(e.target.checked)} />
      <Button variant='primary' size='lg' onClick={finish} disabled={!ready || busy} className='max-sm:w-full'>
        {busy ? 'Preparing…' : `Use ${role === 'initials' ? 'these' : 'this'} ${noun}`}
      </Button>
    </div>
    </>
  );
}

/**
 * Pointer drawing with coalesced events for a smooth line, real pen pressure
 * when available, and simulated pressure otherwise. Repaints once per frame.
 */
function DrawArea({ strokes, onChange, ink, role }: { strokes: Stroke[]; onChange: (s: Stroke[]) => void; ink: string; role: 'signature' | 'initials' }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<Stroke | null>(null);
  const all = useRef<Stroke[]>(strokes);
  const frame = useRef(0);
  all.current = strokes;

  const paint = useCallback(() => {
    frame.current = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const dpr = canvas.width / canvas.clientWidth;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = ink;
    const list = live.current ? [...all.current, live.current] : all.current;
    for (const s of list) {
      const d = outlineToPath(strokeOutline(s, PEN));
      if (d) ctx.fill(new Path2D(d));
    }
  }, [ink]);

  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(paint);
  }, [paint]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [paint]);

  useEffect(() => {
    schedule();
  }, [strokes, ink, schedule]);

  const point = (e: PointerEvent | React.PointerEvent, rect: DOMRect): [number, number, number] => [
    e.clientX - rect.left,
    e.clientY - rect.top,
    e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5
  ];

  return (
    <div>
      <div className='relative overflow-hidden rounded-[8px] bg-[#fbfbf9] shadow-[inset_0_0_0_1px_var(--fk-line)]'>
        <canvas
          ref={canvasRef}
          data-testid='signature-canvas'
          aria-label={`Drawing area for your ${role}. Draw with a mouse, finger, or pen.`}
          role='img'
          className={cn('block w-full cursor-crosshair touch-none', role === 'initials' ? 'h-40' : 'h-52')}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const rect = e.currentTarget.getBoundingClientRect();
            live.current = { points: [point(e, rect)], pen: e.pointerType === 'pen' };
            schedule();
          }}
          onPointerMove={(e) => {
            if (!live.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
            for (const ev of events.length ? events : [e.nativeEvent]) live.current.points.push(point(ev, rect));
            schedule();
          }}
          onPointerUp={() => {
            if (!live.current) return;
            const done = live.current;
            live.current = null;
            onChange([...all.current, done]);
          }}
          onPointerCancel={() => {
            live.current = null;
            schedule();
          }}
        />
        <div aria-hidden className='pointer-events-none absolute inset-x-8 bottom-10 border-b border-dashed border-ink/20' />
        <span aria-hidden className='pointer-events-none absolute bottom-[34px] left-5 text-[15px] text-ink/30'>
          ×
        </span>
        {strokes.length === 0 ? (
          <p className='pointer-events-none absolute inset-x-0 top-5 text-center text-[13px] text-ink-soft'>
            Draw your {role} here
          </p>
        ) : null}
      </div>
      <div className='mt-2 flex gap-1'>
        <Button variant='ghost' size='sm' onClick={() => onChange(strokes.slice(0, -1))} disabled={!strokes.length}>
          Undo stroke
        </Button>
        <Button variant='ghost' size='sm' onClick={() => onChange([])} disabled={!strokes.length}>
          Clear
        </Button>
      </div>
    </div>
  );
}

function TypeArea({
  text,
  onText,
  font,
  onFont,
  ink,
  role
}: {
  text: string;
  onText: (t: string) => void;
  font: string;
  onFont: (f: string) => void;
  ink: string;
  role: 'signature' | 'initials';
}) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    Promise.all(config.fonts.signature.map(loadSignatureFont)).then(() => setLoaded(true));
  }, []);
  const sample = text.trim() || (role === 'initials' ? 'R.O.' : 'Your name');
  return (
    <div>
      <TextInput
        aria-label={role === 'initials' ? 'Your initials' : 'Your name'}
        value={text}
        onChange={(e) => onText(e.target.value)}
        placeholder={role === 'initials' ? 'Initials' : 'Type your name'}
        maxLength={role === 'initials' ? 6 : 60}
        autoFocus
      />
      <div role='radiogroup' aria-label='Handwriting style' className='mt-3 grid gap-2'>
        {config.fonts.signature.map((f) => (
          <button
            key={f.id}
            type='button'
            role='radio'
            aria-checked={font === f.id}
            onClick={() => onFont(f.id)}
            className={cn(
              'flex h-20 items-center justify-between gap-4 rounded-[8px] px-4 text-left transition-shadow',
              font === f.id ? 'shadow-[inset_0_0_0_1.5px_var(--fk-ink)]' : 'shadow-[inset_0_0_0_1px_var(--fk-line)] hover:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--fk-line)_50%,var(--fk-ink))]'
            )}
          >
            <span
              className={cn('min-w-0 truncate leading-[1.6]', text.trim() ? '' : 'opacity-40', !loaded && 'opacity-0')}
              style={{ fontFamily: `'${f.family}', cursive`, fontSize: 30 * f.scale, color: ink }}
            >
              {sample}
            </span>
            <span className='shrink-0 text-[12px] text-ink-soft'>{f.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function UploadArea({
  upload,
  onUpload,
  removeWhite,
  onRemoveWhite
}: {
  upload: { file: File; url: string } | null;
  onUpload: (u: { file: File; url: string } | null) => void;
  removeWhite: boolean;
  onRemoveWhite: (v: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => () => {
    if (upload) URL.revokeObjectURL(upload.url);
  }, [upload]);
  const take = (file?: File | null) => {
    if (file && file.type.startsWith('image/')) onUpload({ file, url: URL.createObjectURL(file) });
  };
  return (
    <div>
      <input ref={input} type='file' accept='image/png,image/jpeg,image/webp' className='sr-only' tabIndex={-1} aria-hidden onChange={(e) => take(e.target.files?.[0])} />
      <button
        type='button'
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          take(e.dataTransfer.files[0]);
        }}
        className={cn(
          'grid h-52 w-full place-items-center rounded-[8px] border border-dashed bg-[#fbfbf9] p-4',
          over ? 'border-ink' : 'border-ink/25'
        )}
      >
        {upload ? (
          <img src={upload.url} alt='Your signature image' className='max-h-40 max-w-full object-contain' />
        ) : (
          <span className='text-[13px] text-ink-soft'>Drop a photo or scan of your signature, or choose a file</span>
        )}
      </button>
      <div className='mt-3'>
        <Checkbox label='Make white paper transparent' checked={removeWhite} onChange={(e) => onRemoveWhite(e.target.checked)} />
      </div>
    </div>
  );
}
