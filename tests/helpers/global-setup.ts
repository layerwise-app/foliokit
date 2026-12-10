import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { generateSamples } from '../../scripts/samples/generate.ts';

/** Generates the sample files once per run, into a temporary folder. */
export default async function setup(project: TestProject) {
  const dir = mkdtempSync(join(tmpdir(), 'foliokit-samples-'));
  await generateSamples(dir);
  project.provide('samplesDir', dir);
  return () => rmSync(dir, { recursive: true, force: true });
}

declare module 'vitest' {
  export interface ProvidedContext {
    samplesDir: string;
  }
}
