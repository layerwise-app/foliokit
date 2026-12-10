import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const samplesSrc = join(root, 'scripts/samples');
const samplesOut = join(root, 'public/samples');
const pdfjsOut = join(root, 'public/pdfjs');

/** Hash of every file that shapes the samples, so edits trigger a rebuild. */
function samplesHash(): string {
  const hash = createHash('sha256');
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else hash.update(entry.name).update(readFileSync(path));
    }
  };
  walk(samplesSrc);
  hash.update(readFileSync(join(root, 'src/engine/pdf/outline.ts')));
  return hash.digest('hex').slice(0, 16);
}

async function ensureSamples(log: (msg: string) => void) {
  const stampFile = join(samplesOut, '.stamp');
  const hash = samplesHash();
  // The stamp holds the hash and the file names, so a deleted sample is rebuilt too.
  if (existsSync(stampFile)) {
    const [stamped, ...names] = readFileSync(stampFile, 'utf8').split('\n').filter(Boolean);
    if (stamped === hash && names.length && names.every((n) => existsSync(join(samplesOut, n)))) return;
  }
  const started = Date.now();
  const { generateSamples } = await import('./samples/generate.ts');
  const written = await generateSamples(samplesOut);
  writeFileSync(stampFile, [hash, ...written.map((p) => basename(p))].join('\n'));
  log(`Generated sample files in ${Date.now() - started} ms`);
}

/** pdf.js reads font data for PDFs that don't embed the standard 14 fonts. */
function ensurePdfjsData() {
  const require = createRequire(import.meta.url);
  const pkgDir = dirname(require.resolve('pdfjs-dist/package.json'));
  const version = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version as string;
  const stampFile = join(pdfjsOut, '.version');
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === version) return;
  mkdirSync(pdfjsOut, { recursive: true });
  cpSync(join(pkgDir, 'standard_fonts'), join(pdfjsOut, 'standard_fonts'), { recursive: true });
  cpSync(join(pkgDir, 'cmaps'), join(pdfjsOut, 'cmaps'), { recursive: true });
  cpSync(join(pkgDir, 'wasm'), join(pdfjsOut, 'wasm'), { recursive: true });
  writeFileSync(stampFile, version);
}

/**
 * Builds the sample PDFs and copies pdf.js data files into `public/` before
 * Vite serves or bundles anything. Both are regenerated only when stale.
 */
export function foliokitAssets(): Plugin {
  let ready: Promise<void> | null = null;
  return {
    name: 'foliokit-assets',
    buildStart() {
      ready ??= (async () => {
        ensurePdfjsData();
        await ensureSamples((msg) => this.info(msg));
      })();
      return ready;
    }
  };
}
