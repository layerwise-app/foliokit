/**
 * Builds every icon and share image from public/logo.svg and the config:
 *
 *   public/logo.png (1024 px), favicon.ico, favicon-16x16.png,
 *   favicon-32x32.png, apple-touch-icon.png, android-chrome-192x192.png,
 *   android-chrome-512x512.png, site.webmanifest, and public/og/*.png
 *   (1200×630 link previews for the home page and each tool).
 *
 * Run with `pnpm icons` after changing the logo, colors, or tool copy.
 * Renders with headless Chrome (Playwright, channel "chrome").
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { config, enabledTools } from '../src/foliokit.config.ts';
import { catalog } from '../src/tools/catalog.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const require = createRequire(import.meta.url);

const logoSvg = readFileSync(join(pub, 'logo.svg'), 'utf8');
// Square, full-bleed version for Apple and Android, which apply their own mask.
const fullBleedSvg = logoSvg.replace(/<rect([^>]*?)rx="[^"]*"/, '<rect$1');

const fontData = (pkg: string, file: string) =>
  readFileSync(join(dirname(require.resolve(`${pkg}/package.json`)), 'files', file)).toString('base64');
const geist = fontData('@fontsource-variable/geist', 'geist-latin-wght-normal.woff2');
const geistMono = fontData('@fontsource-variable/geist-mono', 'geist-mono-latin-wght-normal.woff2');

/**
 * Draws the SVG once, centred, into a canvas of exactly `size` pixels and
 * returns it as PNG. (Screenshotting the page instead can crop or tile it.)
 */
async function renderSvg(page: Page, svg: string, size: number): Promise<Buffer> {
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(sized).toString('base64')}`;
  const png = await page.evaluate(
    async ({ dataUrl, size }) => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, size, size);
      return canvas.toDataURL('image/png');
    },
    { dataUrl, size }
  );
  return Buffer.from(png.split(',')[1], 'base64');
}

/** A Windows .ico that wraps PNG images (supported everywhere since Vista). */
function ico(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.png)]);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function shareHtml(heading: string, summary: string): string {
  const c = config.colors;
  return `<!doctype html><html><head><style>
@font-face{font-family:G;src:url(data:font/woff2;base64,${geist}) format('woff2');font-weight:100 900}
@font-face{font-family:M;src:url(data:font/woff2;base64,${geistMono}) format('woff2');font-weight:100 900}
html,body{margin:0;width:1200px;height:630px;background:${c.canvas};color:${c.ink};font-family:G,sans-serif;overflow:hidden}
.wrap{position:absolute;inset:0;padding:64px 72px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:14px;font-weight:600;font-size:30px;letter-spacing:-0.03em}
.brand svg{width:48px;height:48px}
h1{margin:auto 0 0;font-weight:600;font-size:84px;line-height:1;letter-spacing:-0.045em;max-width:640px}
p{margin:24px 0 0;font-size:30px;line-height:1.3;color:${c.inkSoft};max-width:600px;letter-spacing:-0.01em}
.meta{margin-top:40px;font-family:M,monospace;font-size:21px;color:${c.inkSoft}}
.sheet{position:absolute;right:96px;top:92px;width:300px;height:400px;background:#fff;box-shadow:0 1px 2px rgba(17,17,16,.08),0 18px 40px -12px rgba(17,17,16,.28);transform:rotate(3deg)}
.sheet.back{right:128px;top:116px;transform:rotate(-4deg);background:#fafaf7}
.fold{position:absolute;right:0;top:0;width:0;height:0;border-style:solid;border-width:0 56px 56px 0;border-color:transparent ${c.canvas} ${c.signal} transparent}
.line{position:absolute;left:36px;height:9px;border-radius:2px;background:#e3e3dc}
</style></head><body>
<div class="sheet back"></div>
<div class="sheet"><div class="fold"></div>
${[60, 88, 116, 144, 190, 218, 246, 292, 320]
  .map((top, i) => `<div class="line" style="top:${top}px;width:${[180, 210, 196, 120, 214, 200, 150, 206, 170][i]}px"></div>`)
  .join('')}
</div>
<div class="wrap">
<div class="brand">${logoSvg.replace('<svg ', '<svg aria-hidden="true" ')}${esc(config.name)}</div>
<h1>${esc(heading)}</h1>
<p>${esc(summary)}</p>
<div class="meta">Runs in your browser · no upload · no account</div>
</div></body></html>`;
}

async function main() {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  writeFileSync(join(pub, 'logo.png'), await renderSvg(page, logoSvg, 1024));
  const small: { size: number; png: Buffer }[] = [];
  for (const size of [16, 32, 48]) small.push({ size, png: await renderSvg(page, logoSvg, size) });
  writeFileSync(join(pub, 'favicon.ico'), ico(small));
  writeFileSync(join(pub, 'favicon-16x16.png'), small[0].png);
  writeFileSync(join(pub, 'favicon-32x32.png'), small[1].png);
  writeFileSync(join(pub, 'apple-touch-icon.png'), await renderSvg(page, fullBleedSvg, 180));
  writeFileSync(join(pub, 'android-chrome-192x192.png'), await renderSvg(page, fullBleedSvg, 192));
  writeFileSync(join(pub, 'android-chrome-512x512.png'), await renderSvg(page, fullBleedSvg, 512));
  writeFileSync(
    join(pub, 'site.webmanifest'),
    `${JSON.stringify(
      {
        name: config.name,
        short_name: config.name,
        description: config.description,
        start_url: '/',
        icons: [
          { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }
        ],
        theme_color: config.colors.canvas,
        background_color: config.colors.canvas,
        display: 'standalone'
      },
      null,
      2
    )}\n`
  );

  mkdirSync(join(pub, 'og'), { recursive: true });
  // A page created at the card's exact size: resizing a page that was used
  // for something else and screenshotting at once can repeat or crop the card.
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const shots: [string, string, string][] = [
    ['home', `${config.tagline}.`, `${enabledTools().length} PDF tools. Merge, split, compress, sign, and more.`],
    ...enabledTools().map((id) => [id, catalog[id].heading, catalog[id].summary] as [string, string, string])
  ];
  for (const [name, heading, summary] of shots) {
    await card.setContent(shareHtml(heading, summary));
    await card.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    writeFileSync(join(pub, 'og', `${name}.png`), await card.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1200, height: 630 } }));
  }

  await browser.close();
  console.log(`Wrote icons, site.webmanifest, and ${shots.length} share images to public/`);
}

await main();
