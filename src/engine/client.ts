import { CancelledError } from './pdf/context';
import type { NetEntry, WorkerRequest, WorkerResponse } from './protocol';
import { recordNetEntries } from './network';

export type CallOptions = {
  onProgress?: (fraction: number, label?: string) => void;
  signal?: AbortSignal;
  transfer?: Transferable[];
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  onProgress?: CallOptions['onProgress'];
};

/** An error from the engine, with a machine-readable `code` when known. */
export class EngineError extends Error {
  code?: string;
  constructor(message: string, code?: string, name = 'EngineError') {
    super(message);
    this.name = name;
    this.code = code;
  }
}

class WorkerClient {
  private worker: Worker | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private readonly create: () => Worker;
  private readonly hardStop: boolean;

  constructor(create: () => Worker, hardStop: boolean) {
    this.create = create;
    this.hardStop = hardStop;
  }

  /** Starts the worker ahead of time, so opening a file loads nothing. */
  boot() {
    this.ensure();
  }

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const worker = this.create();
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.receive(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      for (const [, p] of this.pending) p.reject(new EngineError('The PDF engine stopped unexpectedly. Try again.'));
      this.pending.clear();
      this.worker?.terminate();
      this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  private receive(msg: WorkerResponse) {
    if (msg.kind === 'net') {
      recordNetEntries(msg.entries as NetEntry[]);
      return;
    }
    if (msg.kind === 'ready') return;
    const p = this.pending.get(msg.id);
    if (!p) return;
    if (msg.kind === 'progress') {
      p.onProgress?.(msg.fraction, msg.label);
    } else if (msg.kind === 'result') {
      this.pending.delete(msg.id);
      p.resolve(msg.value);
    } else if (msg.kind === 'error') {
      this.pending.delete(msg.id);
      p.reject(
        msg.error.name === 'CancelledError'
          ? new CancelledError()
          : new EngineError(msg.error.message, msg.error.code, msg.error.name)
      );
    }
  }

  call<T>(op: string, args?: unknown, options: CallOptions = {}): Promise<T> {
    const worker = this.ensure();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new CancelledError());
        return;
      }
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress: options.onProgress });
      options.signal?.addEventListener(
        'abort',
        () => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          reject(new CancelledError());
          worker.postMessage({ id: 0, op: 'cancel', args: { id } } satisfies WorkerRequest);
          if (this.hardStop) this.stopIfStuck(id);
        },
        { once: true }
      );
      worker.postMessage({ id, op, args } satisfies WorkerRequest, options.transfer ?? []);
    });
  }

  /**
   * A job stuck in one long synchronous step can't read the cancel message.
   * If it hasn't answered a ping shortly after, restart the worker.
   */
  private stopIfStuck(cancelledId: number) {
    const worker = this.worker;
    if (!worker) return;
    const ping = this.call<boolean>('ping');
    const timer = setTimeout(() => {
      if (this.worker !== worker) return;
      worker.terminate();
      this.worker = null;
      for (const [, p] of this.pending) p.reject(new CancelledError());
      this.pending.clear();
      this.boot();
    }, 1500);
    ping.then(() => clearTimeout(timer)).catch(() => clearTimeout(timer));
    void cancelledId;
  }
}

let renderClient: WorkerClient | null = null;
let jobClient: WorkerClient | null = null;

/** pdf.js rendering: thumbnails, page images, and exports. */
export function renderWorker(): WorkerClient {
  renderClient ??= new WorkerClient(
    () => new Worker(new URL('./worker/render.worker.ts', import.meta.url), { type: 'module', name: 'foliokit-render' }),
    false
  );
  return renderClient;
}

/** pdf-lib writing: every output file. */
export function jobWorker(): WorkerClient {
  jobClient ??= new WorkerClient(
    () => new Worker(new URL('./worker/job.worker.ts', import.meta.url), { type: 'module', name: 'foliokit-jobs' }),
    true
  );
  return jobClient;
}

export function bootEngine() {
  renderWorker().boot();
  jobWorker().boot();
}

export type { WorkerClient };
