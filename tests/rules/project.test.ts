import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.(ts|tsx|js|mjs|jsonc?|css)$/.test(name)) out.push(path);
  }
  return out;
}

const sources = [...files(join(root, 'src')), ...files(join(root, 'scripts')), join(root, 'wrangler.jsonc'), join(root, 'package.json'), join(root, 'vite.config.ts')];
const read = (p: string) => readFileSync(p, 'utf8');

describe('project rules', () => {
  it('sends no email: no email binding, provider, or mail call anywhere', () => {
    const patterns = [/env\.EMAIL/, /send_email/, /AUTH_EMAIL_URL/, /nodemailer|@sendgrid|resend\.emails|mailgun|postmark/i, /better-auth/, /sendVerification|sendEmail|sendMail/];
    const hits = sources.flatMap((p) => patterns.filter((re) => re.test(read(p))).map((re) => `${relative(root, p)}: ${re}`));
    expect(hits).toEqual([]);
    const wrangler = read(join(root, 'wrangler.jsonc'));
    expect(wrangler).not.toMatch(/"send_email"|"EMAIL"/);
  });

  it('keeps the D1 binding named DB that Layerwise needs to recognize the project', () => {
    const wrangler = read(join(root, 'wrangler.jsonc'));
    expect(wrangler).toMatch(/"d1_databases"\s*:\s*\[\s*\{[^}]*"binding"\s*:\s*"DB"/);
  });

  it('has no account routes', () => {
    for (const name of ['sign-in.tsx', 'sign-up.tsx', 'dashboard.tsx', 'forgot-password.tsx', 'api']) {
      expect(existsSync(join(root, 'src/routes', name)), name).toBe(false);
    }
  });

  it('only fetches its own files: no absolute URLs in fetch, workers, or imports', () => {
    const offenders = files(join(root, 'src')).filter((p) => /fetch\(\s*['"`]https?:|new Worker\(\s*['"`]https?:|import\(\s*['"`]https?:/.test(read(p)));
    expect(offenders.map((p) => relative(root, p))).toEqual([]);
  });

  it('keeps pdf-lib out of the page bundle (it runs in the job worker)', () => {
    const uiFiles = files(join(root, 'src')).filter((p) => !p.includes(join('src', 'engine')) && !p.includes('routeTree.gen'));
    const direct = uiFiles.filter((p) => /from '@cantoo\/pdf-lib'|from 'pdfjs-dist/.test(read(p)));
    expect(direct.map((p) => relative(root, p))).toEqual([]);
  });

  it('keeps scripts portable: no absolute paths from a developer machine', () => {
    const all = [...files(join(root, 'scripts')), ...files(join(root, 'tests')), join(root, 'playwright.config.ts'), join(root, 'vitest.config.ts')];
    const offenders = all.filter((p) => /\/Users\/|\/home\/[a-z]|C:\\\\Users/.test(read(p)) && !p.endsWith('project.test.ts'));
    expect(offenders.map((p) => relative(root, p))).toEqual([]);
  });
});
