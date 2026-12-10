import { useCallback, useEffect, useRef, useState } from 'react';
import { config } from '~/foliokit.config';
import { CancelledError, type OutputFile } from '~/engine/pdf/context';

export type JobResult = {
  files: OutputFile[];
  /** Short facts shown with the result, like "9 pages". */
  facts?: string[];
  /** Compress: sizes before and after. */
  sizes?: { before: number; after: number; noSaving: boolean };
  /** How many files a ZIP holds. */
  count?: number;
  note?: string;
};

export type JobState =
  | { status: 'idle' }
  | { status: 'running'; label: string; progress: number; visible: boolean }
  | { status: 'done'; result: JobResult }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

export type JobRunner = (helpers: {
  signal: AbortSignal;
  onProgress: (fraction: number, label?: string) => void;
}) => Promise<JobResult>;

/**
 * Runs a job with progress (shown only after the configured delay) and
 * cancellation. Escape cancels.
 */
export function useJob() {
  const [state, setState] = useState<JobState>({ status: 'idle' });
  const abortRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const run = useCallback(async (label: string, runner: JobRunner) => {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setState({ status: 'running', label, progress: 0, visible: false });
    const timer = setTimeout(() => {
      setState((s) => (s.status === 'running' && abortRef.current === abort ? { ...s, visible: true } : s));
    }, config.limits.progressDelayMs);
    try {
      const result = await runner({
        signal: abort.signal,
        onProgress: (fraction, step) =>
          setState((s) => (s.status === 'running' && abortRef.current === abort ? { ...s, progress: fraction, label: step ?? s.label } : s))
      });
      if (abortRef.current !== abort) return null;
      setState({ status: 'done', result });
      return result;
    } catch (error) {
      if (abortRef.current !== abort) return null;
      if (error instanceof CancelledError || abort.signal.aborted) setState({ status: 'cancelled' });
      else setState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setState({ status: 'idle' });
  }, []);

  useEffect(() => {
    if (state.status !== 'running') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.status, cancel]);

  return { state, run, cancel, reset };
}

export type Job = ReturnType<typeof useJob>;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  const mb = bytes / 1024 / 1024;
  return `${mb.toFixed(mb < 10 ? 2 : mb < 100 ? 1 : 0)} MB`;
}

export function downloadFile(file: OutputFile) {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
