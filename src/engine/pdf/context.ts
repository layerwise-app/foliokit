/** Progress and cancellation for long jobs. */
export type JobContext = {
  /** `fraction` is 0..1. `label` is a short status, like "Image 3 of 12". */
  progress(fraction: number, label?: string): void;
  /**
   * Yields to the event loop so a cancel message can arrive, then throws
   * `CancelledError` if the job was cancelled.
   */
  checkpoint(): Promise<void>;
};

export class CancelledError extends Error {
  constructor() {
    super('The job was cancelled.');
    this.name = 'CancelledError';
  }
}

export const silentContext: JobContext = {
  progress() {},
  async checkpoint() {}
};

export type OutputFile = {
  name: string;
  mime: string;
  bytes: Uint8Array;
};
