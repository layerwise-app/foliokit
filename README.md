<a href="https://layerwise.app"><img src="https://layerwise.app/powered-by.png" alt="Powered by Layerwise" width="174" height="28" /></a>

# Foliokit

PDF tools that never leave your browser. Ten tools, each on its own page:

| Path                | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| `/merge-pdf`        | Combine PDFs in the order of the page grid, keeping bookmarks       |
| `/split-pdf`        | Split by ranges (`1-3, 4, 7-end`), every N pages, or one per page   |
| `/organize-pdf`     | Reorder, turn, delete, and insert blank pages, applied all at once  |
| `/compress-pdf`     | Light, Balanced, or Strong, with a live size estimate for each      |
| `/pdf-to-images`    | PNG or JPEG at 72, 150, or 300 dpi                                  |
| `/images-to-pdf`    | JPEG, PNG, WebP, and HEIC (where the browser can decode it)         |
| `/add-page-numbers` | Six positions, start number, three formats, pages to skip           |
| `/watermark-pdf`    | Text or image, opacity, angle, position or tiled, chosen pages      |
| `/sign-pdf`         | Draw, type, or drop in a signature; initials and date as stamps     |
| `/fill-pdf-form`    | Fill AcroForm fields from a side panel, optionally flatten          |

Every file is parsed, rendered, and written in Web Workers in the visitor's
browser (pdf.js renders, pdf-lib writes). Nothing is uploaded, there are no
accounts, and the strip under each workspace counts network requests made since
a file was opened, using the browser's Resource Timing API. Only tool settings
and the last three saved signatures are kept, in IndexedDB, until the visitor
clears them under **Settings → Clear saved data**.

## Run it

```sh
pnpm install
pnpm dev            # on Layerwise, the dev server is already running
```

| Command             | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `pnpm check-types`  | TypeScript                                                      |
| `pnpm lint`         | oxlint                                                          |
| `pnpm test`         | Engine and project-rule tests (Vitest, Node)                    |
| `pnpm test:e2e`     | Builds, serves the production build, and runs every tool in headless Chrome |
| `pnpm build`        | Production build                                                |
| `pnpm samples`      | Writes the sample files to `public/samples/`                    |
| `pnpm icons`        | Rebuilds favicons, `public/logo.png`, the web manifest, and share images |

`pnpm test:e2e` uses Playwright with the installed Google Chrome, headless. To
test a server that is already running, set `E2E_BASE_URL`, for example
`E2E_BASE_URL=http://127.0.0.1:3000 pnpm test:e2e`.

## Make it yours: `src/foliokit.config.ts`

Everything you are likely to change lives in one file.

| Key                 | What it controls                                                                 |
| ------------------- | -------------------------------------------------------------------------------- |
| `name`, `tagline`, `description` | The product name, the home page heading, page titles, and link previews |
| `colors`            | `canvas` (background), `paper` (sheets and panels), `ink` (text and UI), `inkSoft` (secondary text), `line` (rules), `signal` (the one accent, for primary actions and focus), and `fileEdges` (the edge color that marks each source file in the page grid) |
| `fonts.interface`, `fonts.mono` | CSS font stacks for the UI and for sizes and page counts            |
| `fonts.signature`   | The three handwriting faces for typed signatures (file, label, relative scale)  |
| `tools`             | Which tools exist, in the order of the home page, menus, footer, and sitemap     |
| `hiddenTools`       | Tools to hide without deleting their code                                        |
| `limits`            | Largest file (200 MB), most pages per job (1,000), most files per merge (20), and when the progress bar appears (300 ms) |
| `compression`       | The default level and, per level, whether images are re-encoded, the target dpi, and JPEG quality |
| `savedSignatures`   | How many signatures (and initials) are remembered on the device                  |

Colors are applied as CSS variables from the config at render time, so a
change shows up everywhere. To change the
interface fonts, also change the two Fontsource imports at the top of
`src/styles/design-system.css`. After changing the name, colors, or tool copy,
run `pnpm icons` to refresh the share images.

The words on each tool page (heading, one-line summary, page title and
description, how-to steps, and three FAQs) are in `src/tools/catalog.ts`.

### Hide a tool

1. In `src/foliokit.config.ts`, add its id to `hiddenTools`, for example
   `hiddenTools: ['watermark-pdf'] as ToolId[]`.
2. Save. The tool disappears from the home page, the **All tools** menu, the
   footer, and `/sitemap.xml`, and its page returns 404.

To bring it back, remove the id from `hiddenTools`. (Removing an id from
`tools` hides it the same way.)

### Add a tool

1. Add the id to the `ToolId` type and to `tools` in `src/foliokit.config.ts`.
2. Add its copy to `catalog` in `src/tools/catalog.ts`: name, heading, summary,
   page title and description, accepted files, sample files, three how-to steps,
   and three FAQs.
3. Write the view in `src/tools/views/<name>.tsx`. A view is a hook that
   returns the canvas (usually `<PageGrid>`), the inspector panel, and the
   primary action. `organize.tsx` is the shortest example.
4. If the tool writes a new kind of PDF, add the work to `src/engine/pdf/`
   (plain functions, tested in `tests/engine/`) and expose it as an operation
   in `src/engine/worker/job.worker.ts`. The page never imports pdf-lib or
   pdf.js directly; it calls workers through `jobWorker()` and `renderWorker()`.
5. Create the route `src/routes/<id>.tsx`, copying any existing tool route:

   ```tsx
   export const Route = createFileRoute('/<id>')({
     ...toolRoute('<id>'),
     component: () => <ToolPage id='<id>' useTool={useYourTool} />
   });
   ```

   `toolRoute` adds the page title, description, share image,
   SoftwareApplication and FAQ structured data, and the 404 when hidden. The
   sitemap and menus pick the tool up from the config.
6. Run `pnpm icons` for its share image, then `pnpm check-types`, `pnpm test`,
   and `pnpm test:e2e`.

## Sample files

Every tool has **Try with sample files**. The samples are generated in code, so
there are no binary fixtures in the repository:

- `lease-14-larkspur-lane.pdf`: a 6-page residential lease for 14 Larkspur
  Lane between Harbor & Pine Property Co. and a tenant, with bookmarks
- `marlow-print-studio-invoices.pdf`: a 3-page invoice pack from Marlow Print
  Studio, one page with a photo proof
- `tide-pools-class-handout.pdf`: a 12-page class handout on tide pools,
  scanned-looking (slightly turned, grainy page images)
- `rental-application.pdf`: a 1-page fillable rental application with text
  fields, a dropdown, radio buttons, and checkboxes
- `tide-pool-notes-1.jpg`, `tide-pool-notes-2.jpg`, `tide-pool-sketch.png`:
  images for Images to PDF

The generator is `scripts/samples/generate.ts`. A Vite plugin
(`scripts/vite-foliokit-assets.ts`) runs it when the dev server or a build
starts, only when the generator's source has changed or a sample is missing,
and copies pdf.js's font and CMap data to `public/pdfjs/`. Both folders are
build output and are not committed. To regenerate by hand, run `pnpm samples`
(or `node scripts/samples/generate.ts <folder>` to write elsewhere).

## Required by Layerwise: the `DB` binding

`wrangler.jsonc` declares a D1 database with the binding `DB`. **Keep it.**
The Layerwise app uses it to recognize this project; without it, Layerwise
treats the project as missing. Foliokit never reads or writes the database,
and no file data is stored in it. A project-rule test (`tests/rules/`) fails if
the binding is removed.

## How it's built

- **TanStack Start** with server rendering, so every tool page, its how-to, and
  its FAQs are in the HTML. Hosted on Cloudflare Workers; the Worker only
  serves pages.
- **pdf.js** (`pdfjs-dist`) renders thumbnails and pages in a module worker on
  `OffscreenCanvas`. **@cantoo/pdf-lib** (a maintained pdf-lib fork that can
  open encrypted PDFs) writes every output in a second worker. Each job reports
  progress, and Cancel or Esc stops it; a job that doesn't stop is ended by
  restarting the worker.
- Encrypted PDFs ask for the password and are unlocked in memory only. Outputs
  are saved without the password, and the result screen says so.
- Compression re-encodes photographic images to JPEG at the level's dpi,
  leaving text and vector art alone; Light only removes unused objects and
  metadata. If the result isn't smaller, Foliokit gives back the original file
  and says so.
- Drawn signatures are smoothed with perfect-freehand and saved as vector
  paths; typed signatures become glyph outlines (opentype.js); both stay
  vector in the PDF. Image signatures are embedded at full resolution.
- Keyboard: ⌘/Ctrl-O open, ⌘/Ctrl-S run or download, Delete removes, R and
  Shift-R turn, arrows move focus, ⌘/Ctrl-arrows move pages, ⌘/Ctrl-Z undo,
  `?` lists everything.

## Fonts and licenses

All fonts are self-hosted and open-licensed.

| Font                 | Used for                    | License       | Source                                   |
| -------------------- | --------------------------- | ------------- | ---------------------------------------- |
| Geist                | Interface                   | SIL OFL 1.1   | Vercel, via `@fontsource-variable/geist` |
| Geist Mono           | Sizes, page counts, numbers | SIL OFL 1.1   | Vercel, via `@fontsource-variable/geist-mono` |
| Mrs Saint Delafield  | Typed signatures ("Formal") | SIL OFL 1.1   | Alejandro Paul (Sudtipos), `public/fonts/signature/` |
| La Belle Aurore      | Typed signatures ("Pen")    | SIL OFL 1.1   | Kimberly Geswein, `public/fonts/signature/` |
| Nothing You Could Do | Typed signatures ("Quick")  | SIL OFL 1.1   | Kimberly Geswein, `public/fonts/signature/` |
| Courier Prime        | The sample class handout only (build time) | SIL OFL 1.1 | The Courier Prime Project Authors, `scripts/samples/fonts/` |

The license text for each bundled TTF sits next to it. Libraries: pdf.js
(Apache 2.0), @cantoo/pdf-lib, fflate, perfect-freehand, opentype.js, and
dnd-kit (MIT).

## Logo and icons

The logo is `public/logo.svg`: a white folio sheet with a folded corner in the
signal color and an "F", on an ink tile. `pnpm icons` renders it to
`public/logo.png` (1024 px), `favicon.ico`, the 16 and 32 px favicons, the
Apple touch icon, the Android icons, and `site.webmanifest`, and renders the
1200×630 share images in `public/og/` from the config and catalog.
