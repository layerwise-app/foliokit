/**
 * Foliokit configuration — the one file to edit when you make this template
 * your own. The README explains each section.
 *
 * Everything here is read on the server (page titles, the sitemap, the home
 * page index) and in the browser (the workspace and the PDF engine).
 */

export type ToolId =
  | 'merge-pdf'
  | 'split-pdf'
  | 'organize-pdf'
  | 'compress-pdf'
  | 'pdf-to-images'
  | 'images-to-pdf'
  | 'add-page-numbers'
  | 'watermark-pdf'
  | 'sign-pdf'
  | 'fill-pdf-form';

export type CompressionLevelId = 'light' | 'balanced' | 'strong';

export type CompressionLevel = {
  label: string;
  summary: string;
  /** Re-encode embedded images to JPEG. `false` only cleans up the file. */
  recodeImages: boolean;
  /** Target resolution for re-encoded images, in dots per inch of the page. */
  dpi: number;
  /** JPEG quality from 0 to 1. */
  jpegQuality: number;
};

export const config = {
  name: 'Foliokit',
  /** Used in the home page heading, page titles, and link previews. */
  tagline: 'PDF tools that never leave your browser',
  description:
    'Merge, split, organize, compress, convert, number, watermark, sign, and fill PDFs in your browser. Files are never uploaded and there is no account.',

  /**
   * Interface colors. `signal` is the single accent, used only for primary
   * actions and keyboard focus. Text on `signal` uses `ink`.
   */
  colors: {
    canvas: '#ECECE8',
    paper: '#FFFFFF',
    ink: '#111110',
    inkSoft: '#55554E',
    line: '#D6D6CF',
    signal: '#FF4A1C',
    /** Thin edge on each page thumbnail that marks which file it came from. */
    fileEdges: [
      '#2D55D8',
      '#0B8A6A',
      '#C98300',
      '#9640B5',
      '#D23F6E',
      '#3E7C91',
      '#7A6A00',
      '#B4521C'
    ]
  },

  /**
   * Fonts. The interface and mono faces are self-hosted through Fontsource
   * packages imported in `src/styles/design-system.css`; change both places
   * together. Signature fonts are TTF files in `public/fonts/signature/`.
   */
  fonts: {
    interface: "'Geist Variable', ui-sans-serif, system-ui, sans-serif",
    mono: "'Geist Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace",
    signature: [
      {
        id: 'delafield',
        label: 'Formal',
        family: 'Mrs Saint Delafield',
        file: '/fonts/signature/MrsSaintDelafield-Regular.ttf',
        /** Size relative to the other faces, so all three look alike. */
        scale: 1.25
      },
      {
        id: 'aurore',
        label: 'Pen',
        family: 'La Belle Aurore',
        file: '/fonts/signature/LaBelleAurore-Regular.ttf',
        scale: 1
      },
      {
        id: 'nothing',
        label: 'Quick',
        family: 'Nothing You Could Do',
        file: '/fonts/signature/NothingYouCouldDo-Regular.ttf',
        scale: 0.95
      }
    ]
  },

  /**
   * The tools, in the order they appear on the home page and in menus.
   * To hide a tool, add its id to `hiddenTools`: it disappears from the home
   * page, the navigation, and the sitemap, and its page returns 404.
   */
  tools: [
    'merge-pdf',
    'split-pdf',
    'organize-pdf',
    'compress-pdf',
    'pdf-to-images',
    'images-to-pdf',
    'add-page-numbers',
    'watermark-pdf',
    'sign-pdf',
    'fill-pdf-form'
  ] satisfies ToolId[] as ToolId[],
  hiddenTools: [] as ToolId[],

  limits: {
    /** Largest file a visitor can open, in bytes. */
    maxFileBytes: 200 * 1024 * 1024,
    /** Most pages in one job (all files together). */
    maxPagesPerJob: 1000,
    /** Most files in one merge. */
    maxFilesPerMerge: 20,
    /** Show a progress bar when a job takes longer than this, in ms. */
    progressDelayMs: 300
  },

  compression: {
    defaultLevel: 'balanced' as CompressionLevelId,
    levels: {
      light: {
        label: 'Light',
        summary: 'Removes unused objects and metadata. Pages stay identical.',
        recodeImages: false,
        dpi: 0,
        jpegQuality: 1
      },
      balanced: {
        label: 'Balanced',
        summary: 'Re-encodes images at 150 dpi. Text stays sharp.',
        recodeImages: true,
        dpi: 150,
        jpegQuality: 0.72
      },
      strong: {
        label: 'Strong',
        summary: 'Re-encodes images at 96 dpi. Smallest file, softer images.',
        recodeImages: true,
        dpi: 96,
        jpegQuality: 0.55
      }
    } satisfies Record<CompressionLevelId, CompressionLevel>
  },

  /** How many signatures are remembered on the device for the Sign tool. */
  savedSignatures: 3
};

export type FoliokitConfig = typeof config;

/** Tools that are listed and reachable, in display order. */
export function enabledTools(): ToolId[] {
  return config.tools.filter((id) => !config.hiddenTools.includes(id));
}

export function isToolEnabled(id: ToolId): boolean {
  return enabledTools().includes(id);
}
