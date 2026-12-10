import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '~/components/kit/button';
import { TextInput } from '~/components/kit/fields';
import { SiteHeader } from '~/components/site/SiteHeader';
import { config } from '~/foliokit.config';
import { bootEngine, renderWorker } from '~/engine/client';
import { clearFileOpened } from '~/engine/network';
import type { OpenResult } from '~/engine/protocol';
import { cn } from '~/lib/utils';
import type { ToolInfo } from '~/tools/catalog';
import type { GridCapabilities } from './PageGrid';
import { PrivacyStrip } from './PrivacyStrip';
import { ShortcutsDialog, useModKey } from './ShortcutsDialog';
import { useTouchLayout } from './touch';
import { createWorkspace, targetIds, uid, useWorkspaceState, type SourceFile, type Workspace } from './store';
import { releaseDoc, usePageImage } from './thumbs';
import { downloadFile, formatBytes, useJob, type Job, type JobResult, type JobRunner } from './use-job';
import { fromFile, loadSamples, openFiles, openPdfFile, type IncomingFile } from './open-files';

export type ToolViewModel = {
  /** The editing surface once a file is open (usually the page grid). */
  canvas: ReactNode;
  inspector: ReactNode;
  action: { label: string; disabledReason?: string; run: JobRunner; busyLabel: string };
  /** Enables the page shortcuts (R, Delete, ⌘-arrows). */
  capabilities: GridCapabilities & { insertBlank?: boolean };
  /** Extra line under the primary button, e.g. an estimate. */
  footnote?: ReactNode;
};

export type ToolContext = { ws: Workspace; tool: ToolInfo; job: Job };
export type ToolHook = (ctx: ToolContext) => ToolViewModel;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

export function ToolWorkspace({ tool, useTool }: { tool: ToolInfo; useTool: ToolHook }) {
  const ws = useMemo(() => createWorkspace(), []);
  const modKey = useModKey();
  const touch = useTouchLayout();
  const canvasRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const job = useJob();
  const files = useWorkspaceState(ws, (s) => s.files);
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const canUndo = useWorkspaceState(ws, (s) => s.past.length > 0);
  const canRedo = useWorkspaceState(ws, (s) => s.future.length > 0);
  const [notices, setNotices] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const view = useTool({ ws, tool, job });
  const readyCount = files.filter((f) => f.status === 'ready').length;
  const ready = readyCount > 0 && pages.length > 0;
  const result = job.state.status === 'done' ? job.state.result : null;
  const showPanel = ready || !!result;
  const pageWord = (n: number) => (tool.accept === 'images' ? (n === 1 ? 'image' : 'images') : n === 1 ? 'page' : 'pages');

  // When a result arrives, bring it into view (on phones it sits above the
  // options) and move focus to its heading for screen readers.
  useEffect(() => {
    if (!result) return;
    scrollerRef.current?.scrollTo({ top: 0 });
    const top = canvasRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.5) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      canvasRef.current?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
    }
    document.getElementById('result-heading')?.focus({ preventScroll: true });
  }, [result]);

  // Start the workers now, so opening a file loads nothing new.
  useEffect(() => {
    bootEngine();
  }, []);

  // Close everything when leaving the tool.
  useEffect(
    () => () => {
      for (const f of ws.getState().files) if (f.kind === 'pdf') releaseDoc(f.id);
      clearFileOpened();
    },
    [ws]
  );

  const open = useCallback(
    async (incoming: IncomingFile[]) => {
      if (!incoming.length) return;
      job.reset();
      const report = await openFiles(ws, incoming, tool);
      setNotices(report.skipped);
    },
    [ws, tool, job]
  );

  const startOver = useCallback(() => {
    job.reset();
    for (const f of ws.getState().files) if (f.kind === 'pdf') releaseDoc(f.id);
    ws.reset();
    clearFileOpened();
    setNotices([]);
  }, [ws, job]);

  const trySamples = useCallback(async () => {
    setLoadingSamples(true);
    try {
      startOver();
      await open(await loadSamples(tool.samples));
    } catch (e) {
      setNotices([(e as Error).message]);
    } finally {
      setLoadingSamples(false);
    }
  }, [open, startOver, tool.samples]);

  const runAction = useCallback(() => {
    if (view.action.disabledReason || job.state.status === 'running') return;
    void job.run(view.action.busyLabel, view.action.run);
  }, [job, view.action]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'o') {
        e.preventDefault();
        inputRef.current?.click();
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        if (result) result.files.forEach(downloadFile);
        else if (ready) runAction();
        return;
      }
      if (isTyping(e.target) || document.querySelector('[role=dialog]')) return;
      if (e.key === '?' || (e.shiftKey && key === '/')) {
        e.preventDefault();
        setShortcuts(true);
        return;
      }
      if (!ready || result || job.state.status === 'running') return;
      const caps = view.capabilities;
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) ws.redo();
        else ws.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        ws.redo();
        return;
      }
      if (mod && key === 'a' && caps.select) {
        e.preventDefault();
        ws.selectAll();
        return;
      }
      if (mod || e.altKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && caps.remove) {
        e.preventDefault();
        ws.deletePages(targetIds(ws.getState()));
        return;
      }
      if (key === 'r' && caps.rotate) {
        e.preventDefault();
        ws.rotatePages(targetIds(ws.getState()), e.shiftKey ? -90 : 90);
        return;
      }
      if (e.key === 'Escape' && ws.getState().selected.length) {
        ws.clearSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ws, ready, result, job.state.status, view.capabilities, runAction]);

  // Drag and drop anywhere on the workspace.
  const dragDepth = useRef(0);
  const dropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes('Files')) e.preventDefault();
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      void open([...e.dataTransfer.files].map(fromFile));
    }
  };

  const accept = tool.accept === 'pdf' ? 'application/pdf,.pdf' : 'image/*,.heic,.heif';
  const totalSize = files.reduce((s, f) => s + f.size, 0);
  const pending = files.filter((f) => f.status !== 'ready');
  const running = job.state.status === 'running' ? job.state : null;

  const shortcut = touch ? null : <kbd className='kbd ml-1 border-ink/20 bg-transparent'>{modKey} S</kbd>;
  const note = !ready ? 'Open a file to start.' : (view.action.disabledReason ?? view.footnote ?? 'Runs on this device. Nothing is uploaded.');
  const actionArea = (compact: boolean) => (
    <>
      {compact ? (
        <p className='num mb-2 flex items-baseline justify-between gap-3 text-[12px] text-ink-soft'>
          <span className='shrink-0'>
            {readyCount} {readyCount === 1 ? 'file' : 'files'} · {pages.length} {pageWord(pages.length)}
          </span>
          {result ? <span className='min-w-0 truncate text-ink'>Done · {result.files[0]?.name}</span> : null}
        </p>
      ) : null}
      {job.state.status === 'error' ? (
        <p role='alert' className={cn('rounded-[5px] bg-[#b3260f]/[0.07] px-3 py-2 text-[13px] leading-5 text-[#8f1d0b]', compact ? 'mb-2' : 'mb-3')}>
          {job.state.message}
        </p>
      ) : null}
      {job.state.status === 'cancelled' ? (
        <p role='status' className={cn('text-[13px] text-ink-soft', compact ? 'mb-2' : 'mb-3')}>
          Cancelled. Nothing was changed.
        </p>
      ) : null}
      {result ? (
        <div className='flex gap-2'>
          <Button variant='primary' size='lg' className='flex-1' onClick={() => result.files.forEach(downloadFile)}>
            Download
            {shortcut}
          </Button>
          <Button variant='outline' size='lg' onClick={() => job.reset()}>
            Edit
          </Button>
        </div>
      ) : (
        <>
          <Button variant='primary' size='lg' className='w-full' disabled={!ready || !!view.action.disabledReason || !!running} onClick={runAction}>
            {running ? `${running.label}…` : view.action.label}
            {!running ? shortcut : null}
          </Button>
          {compact ? (
            view.action.disabledReason || view.footnote ? <p className='mt-1.5 text-[12px] leading-4 text-ink-soft'>{view.action.disabledReason ?? view.footnote}</p> : null
          ) : (
            <p className='mt-2 min-h-4 text-[12px] leading-4 text-ink-soft'>{note}</p>
          )}
        </>
      )}
    </>
  );

  return (
    <>
      <SiteHeader onShowShortcuts={() => setShortcuts(true)} />
      <input
        ref={inputRef}
        type='file'
        accept={accept}
        multiple={tool.multiple}
        className='sr-only'
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const list = [...(e.target.files ?? [])].map(fromFile);
          e.target.value = '';
          void open(list);
        }}
      />
      <main
        id='workspace'
        aria-label={`${tool.name} workspace`}
        className={cn('relative grid border-b border-line lg:h-[calc(100dvh-3rem)] lg:min-h-[600px]', showPanel && 'lg:grid-cols-[minmax(0,1fr)_340px]')}
        {...dropProps}
      >
        {/* Canvas */}
        <div ref={canvasRef} className={cn('relative flex min-w-0 scroll-mt-12 flex-col lg:min-h-0', ready ? 'min-h-[50dvh]' : 'min-h-[calc(100dvh-3rem-2.5rem)]')}>
          {ready ? (
            <div className='flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-5'>
              <h1 className='truncate text-[14px] font-semibold tracking-[-0.02em]'>{tool.heading}</h1>
              <span className='num hidden truncate text-[12px] text-ink-soft sm:inline'>
                · {readyCount} {readyCount === 1 ? 'file' : 'files'} · {pages.length} {pageWord(pages.length)} · {formatBytes(totalSize)}
              </span>
              <div className='ml-auto flex items-center gap-1'>
                {view.capabilities.reorder || view.capabilities.rotate || view.capabilities.remove ? (
                  <>
                    <Button variant='ghost' size='icon-sm' onClick={() => ws.undo()} disabled={!canUndo || !!result} title={`Undo (${modKey} Z)`} aria-label='Undo'>
                      <svg viewBox='0 0 16 16' fill='none' stroke='currentColor' strokeWidth='1.5' strokeLinecap='round'>
                        <path d='M5 3.5 2.5 6 5 8.5M3 6h6.5a3.5 3.5 0 0 1 0 7H7' />
                      </svg>
                    </Button>
                    <Button variant='ghost' size='icon-sm' onClick={() => ws.redo()} disabled={!canRedo || !!result} title={`Redo (Shift ${modKey} Z)`} aria-label='Redo'>
                      <svg viewBox='0 0 16 16' fill='none' stroke='currentColor' strokeWidth='1.5' strokeLinecap='round'>
                        <path d='M11 3.5 13.5 6 11 8.5M13 6H6.5a3.5 3.5 0 0 0 0 7H9' />
                      </svg>
                    </Button>
                    <span className='mx-1 h-4 w-px bg-line' aria-hidden />
                  </>
                ) : null}
                <Button variant='ghost' size='sm' onClick={() => inputRef.current?.click()} disabled={!!running}>
                  {tool.multiple ? 'Add files' : 'Replace file'}
                </Button>
                <Button variant='ghost' size='sm' onClick={startOver} disabled={!!running}>
                  Start over
                </Button>
              </div>
            </div>
          ) : null}

          {notices.length ? (
            <div role='status' className='flex items-start gap-3 border-b border-line bg-paper px-4 py-2.5 text-[13px] sm:px-5'>
              <ul className='flex-1 space-y-0.5'>
                {notices.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <button type='button' className='text-ink-soft hover:text-ink' onClick={() => setNotices([])}>
                Dismiss
              </button>
            </div>
          ) : null}

          {pending.length ? <FileStatusList ws={ws} files={pending} /> : null}

          <div ref={scrollerRef} className='relative min-h-0 flex-1 overflow-auto'>
            {result ? (
              <ResultView
                result={result}
                tool={tool}
                unlocked={files.filter((f) => f.password).map((f) => f.name)}
                onBack={() => job.reset()}
                onStartOver={startOver}
              />
            ) : ready ? (
              <div className={cn('min-h-full px-4 pt-7 pb-24 sm:px-8 sm:pt-9', running && 'pointer-events-none')}>{view.canvas}</div>
            ) : (
              <EmptyState
                tool={tool}
                onChoose={() => inputRef.current?.click()}
                onSamples={trySamples}
                loadingSamples={loadingSamples}
                busy={files.some((f) => f.status === 'opening')}
              />
            )}
            {dragging ? (
              <div className='pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-[10px] border-2 border-dashed border-ink bg-canvas/85'>
                <p className='text-lg font-semibold tracking-[-0.02em]'>Drop to open {tool.accept === 'pdf' ? (tool.multiple ? 'PDFs' : 'the PDF') : 'images'}</p>
              </div>
            ) : null}
          </div>

          {running?.visible ? <ProgressBar job={job} label={running.label} progress={running.progress} /> : null}
          <PrivacyStrip />
        </div>

        {/* Inspector */}
        {showPanel ? (
          <aside aria-label='Options' className={cn('flex min-h-0 flex-col border-line bg-paper max-lg:border-t lg:border-l', result && 'max-lg:hidden')}>
            <div className='min-h-0 flex-1 overflow-auto'>
              {result ? (
                <p role='note' className='border-b border-line bg-canvas/60 px-5 py-3 text-[12px] leading-[18px] text-ink-soft'>
                  These are the options this file was made with. Select <span className='font-medium text-ink'>Edit</span> to change them and make a new one.
                </p>
              ) : null}
              <div inert={!!result} className={cn(result && 'opacity-55')}>
                {view.inspector}
              </div>
            </div>
            <div className='sticky bottom-0 z-10 border-t border-line bg-paper px-5 py-4 max-lg:hidden'>
              {actionArea(false)}
            </div>
          </aside>
        ) : null}

        {/* Phones and narrow windows: the main button stays in reach. */}
        {showPanel ? (
          <div data-phone-bar className='sticky bottom-0 z-30 border-t border-line bg-paper px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgb(17_17_16/0.25)] lg:hidden'>
            {actionArea(true)}
          </div>
        ) : null}
      </main>
      <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
    </>
  );
}

function EmptyState({
  tool,
  onChoose,
  onSamples,
  loadingSamples,
  busy
}: {
  tool: ToolInfo;
  onChoose: () => void;
  onSamples: () => void;
  loadingSamples: boolean;
  busy: boolean;
}) {
  const what = tool.accept === 'pdf' ? (tool.multiple ? 'PDFs' : 'a PDF') : 'images';
  const modKey = useModKey();
  return (
    <div className='flex min-h-full items-center justify-center p-4 sm:p-10'>
      <div className='w-full max-w-[640px] rounded-[12px] border border-dashed border-ink/25 px-6 py-12 text-center sm:px-12 sm:py-16'>
        <h1 className='text-[32px] leading-[1.05] tracking-[-0.035em] sm:text-[44px]'>{tool.heading}</h1>
        <p className='mx-auto mt-3 max-w-[42ch] text-[15px] leading-6 text-ink-soft'>{tool.summary}</p>
        <div className='mt-8 flex flex-col items-center justify-center gap-2 sm:flex-row'>
          <Button variant='primary' size='lg' onClick={onChoose} disabled={busy} className='min-w-44'>
            {busy ? 'Opening…' : `Choose ${what}`}
          </Button>
          <Button variant='outline' size='lg' onClick={onSamples} disabled={loadingSamples || busy}>
            {loadingSamples ? 'Loading samples…' : 'Try with sample files'}
          </Button>
        </div>
        {/* Dropping files and keyboard shortcuts need a desktop: hidden on touch layouts, in CSS so it never flashes. */}
        <p className='mt-5 text-[13px] text-ink-soft max-lg:hidden pointer-coarse:hidden'>
          or drop {what} anywhere here · <kbd className='kbd'>{modKey}</kbd> <kbd className='kbd'>O</kbd>
        </p>
        <p className='num mt-8 text-[11px] text-ink-soft'>
          {tool.accept === 'pdf' ? 'PDF' : 'JPEG · PNG · WebP · HEIC'} · up to {formatBytes(config.limits.maxFileBytes)}
          {tool.multiple ? ` · ${config.limits.maxFilesPerMerge} files` : ''} · {config.limits.maxPagesPerJob.toLocaleString()} pages
        </p>
      </div>
    </div>
  );
}

function FileStatusList({ ws, files }: { ws: Workspace; files: SourceFile[] }) {
  return (
    <ul className='border-b border-line bg-paper'>
      {files.map((f) => (
        <li key={f.id} className='flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 text-[13px] last:border-b-0 sm:px-5'>
          <span className='min-w-0 max-w-[40ch] truncate font-medium'>{f.name}</span>
          <span className='num text-[12px] text-ink-soft'>{formatBytes(f.size)}</span>
          {f.status === 'opening' ? <span className='text-ink-soft'>Opening…</span> : null}
          {f.status === 'error' ? <span className='text-[#8f1d0b]'>{f.error}</span> : null}
          {f.status === 'locked' ? <PasswordForm ws={ws} file={f} /> : null}
          {f.status !== 'opening' ? (
            <Button variant='ghost' size='sm' className='ml-auto' onClick={() => ws.removeFile(f.id)}>
              Remove
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function PasswordForm({ ws, file }: { ws: Workspace; file: SourceFile }) {
  const [password, setPassword] = useState('');
  const id = `pw-${file.id}`;
  return (
    <form
      className='flex w-full flex-wrap items-center gap-2 sm:w-auto'
      onSubmit={(e) => {
        e.preventDefault();
        void openPdfFile(ws, file.id, password);
      }}
    >
      <label htmlFor={id} className='text-ink-soft'>
        {file.error ?? 'Locked with a password.'}
      </label>
      <TextInput
        id={id}
        type='password'
        autoComplete='off'
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder='Password'
        aria-invalid={!!file.error}
        className='h-8 w-44'
      />
      <Button type='submit' variant='ink' size='sm' disabled={!password}>
        Unlock
      </Button>
      <span className='w-full text-[12px] text-ink-soft sm:w-auto'>Unlocked in memory only.</span>
    </form>
  );
}

function ProgressBar({ job, label, progress }: { job: Job; label: string; progress: number }) {
  return (
    <div className='absolute inset-x-0 bottom-8 z-30 flex justify-center px-4 pb-4'>
      <div role='status' aria-live='polite' className='flex w-full max-w-md items-center gap-3 rounded-[8px] bg-ink px-4 py-3 text-paper shadow-panel'>
        <div className='min-w-0 flex-1'>
          <div className='flex items-baseline justify-between gap-3 text-[13px]'>
            <span className='truncate'>{label}</span>
            <span className='num text-[12px] text-paper/70'>{Math.round(progress * 100)}%</span>
          </div>
          <div className='mt-2 h-[3px] overflow-hidden rounded-full bg-white/15'>
            <div className='h-full bg-signal transition-[width] duration-200' style={{ width: `${Math.max(2, progress * 100)}%` }} />
          </div>
        </div>
        <Button variant='ghost' size='sm' className='text-paper hover:bg-white/10' onClick={job.cancel}>
          Cancel <kbd className='kbd border-white/20 bg-transparent text-paper'>Esc</kbd>
        </Button>
      </div>
    </div>
  );
}

/** The finished file, with a preview rendered from the output itself. */
function ResultView({
  result,
  tool,
  unlocked,
  onBack,
  onStartOver
}: {
  result: JobResult;
  tool: ToolInfo;
  /** Names of source files that were opened with a password. */
  unlocked: string[];
  onBack: () => void;
  onStartOver: () => void;
}) {
  const file = result.files[0];
  const isPdf = file?.mime === 'application/pdf';
  const [preview, setPreview] = useState<{ docId: string; info: OpenResult } | null>(null);
  const [previewError, setPreviewError] = useState(false);

  useEffect(() => {
    if (!isPdf) return;
    const docId = uid('out');
    let alive = true;
    renderWorker()
      .call<OpenResult>('open', { docId, bytes: file.bytes })
      .then((info) => alive && setPreview({ docId, info }))
      .catch(() => alive && setPreviewError(true));
    return () => {
      alive = false;
      releaseDoc(docId);
    };
  }, [file, isPdf]);

  const image = usePageImage(preview?.docId ?? null, 0, 520, true);
  const first = preview?.info.pages[0];

  return (
    <div className='flex min-h-full items-center justify-center px-4 py-10 sm:px-10'>
      <div className='grid w-full max-w-[760px] items-center gap-8 sm:grid-cols-[minmax(0,240px)_1fr] sm:gap-12'>
        <div className='mx-auto w-[min(60vw,240px)]'>
          {isPdf ? (
            <div className='sheet relative w-full overflow-hidden rounded-[2px]' style={{ aspectRatio: first ? `${first.width} / ${first.height}` : '612 / 792' }}>
              {image ? <img src={image} alt={`First page of ${file.name}`} className='absolute inset-0 size-full' /> : null}
              {previewError ? <p className='absolute inset-0 grid place-items-center p-4 text-center text-[12px] text-ink-soft'>Preview unavailable</p> : null}
            </div>
          ) : (
            <div className='sheet grid aspect-[612/792] w-full place-items-center rounded-[2px]'>
              <div className='text-center'>
                <p className='num text-[28px] tracking-[-0.03em]'>{file.name.endsWith('.zip') ? 'ZIP' : file.name.split('.').pop()?.toUpperCase()}</p>
                {result.count ? <p className='num mt-1 text-[12px] text-ink-soft'>{result.count} files inside</p> : null}
              </div>
            </div>
          )}
        </div>
        <div>
          <p className='num text-[12px] text-ink-soft'>Done · made on this device</p>
          <h2 id='result-heading' tabIndex={-1} className='mt-2 text-[26px] leading-tight tracking-[-0.03em] break-words outline-none sm:text-[30px]'>{file.name}</h2>
          {result.sizes ? (
            <div className='mt-5'>
              <p className='num flex flex-wrap items-baseline gap-x-3 text-[22px] tracking-[-0.02em]'>
                <span className='text-ink-soft line-through decoration-1'>{formatBytes(result.sizes.before)}</span>
                <span aria-hidden>→</span>
                <span>{formatBytes(result.sizes.after)}</span>
                {!result.sizes.noSaving ? (
                  <span className='rounded-[4px] bg-ink px-2 py-0.5 text-[15px] text-paper'>
                    −{Math.round((1 - result.sizes.after / result.sizes.before) * 100)}%
                  </span>
                ) : null}
              </p>
              {result.sizes.noSaving ? (
                <p className='mt-2 text-[14px] leading-6 text-ink-soft'>
                  {unlocked.length
                    ? 'No saving was possible at this level, so this is your original file, unlocked.'
                    : 'No saving was possible at this level, so this is your original file, unchanged.'}
                </p>
              ) : null}
            </div>
          ) : null}
          <ul className='num mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-soft'>
            <li>{formatBytes(file.bytes.length)}</li>
            {preview ? <li>{preview.info.pageCount} {preview.info.pageCount === 1 ? 'page' : 'pages'}</li> : null}
            {result.count ? <li>{result.count} files</li> : null}
            {result.facts?.map((f) => <li key={f}>{f}</li>)}
          </ul>
          {result.note ? <p className='mt-3 text-[14px] leading-6 text-ink-soft'>{result.note}</p> : null}
          {unlocked.length ? (
            <p role='note' className='mt-4 rounded-[6px] border border-line bg-canvas/60 px-3.5 py-2.5 text-[14px] leading-6'>
              <strong className='font-medium'>This copy isn’t password-protected.</strong>{' '}
              <span className='text-ink-soft'>
                {unlocked.length === 1 ? `“${unlocked[0]}” was` : `${unlocked.length} of the files were`} unlocked with your password, and the result is saved
                without one. Anyone with this file can open it.
              </span>
            </p>
          ) : null}
          <div className='mt-7 flex flex-wrap gap-2'>
            <Button variant='primary' size='lg' onClick={() => result.files.forEach(downloadFile)}>
              Download {file.name.endsWith('.zip') ? 'ZIP' : tool.accept === 'pdf' && !isPdf ? 'image' : 'PDF'}
            </Button>
            <Button variant='outline' size='lg' onClick={onBack}>
              Back to editing
            </Button>
            <Button variant='ghost' size='lg' onClick={onStartOver}>
              Start over
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
