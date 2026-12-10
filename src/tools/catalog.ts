import type { ToolId } from '~/foliokit.config';

export type Faq = { q: string; a: string };

export type ToolInfo = {
  id: ToolId;
  path: `/${ToolId}`;
  /** Short name used in menus and the home page index. */
  name: string;
  /** The page's <h1>. */
  heading: string;
  /** One line on what the tool does. */
  summary: string;
  seoTitle: string;
  seoDescription: string;
  /** What the drop zone accepts. */
  accept: 'pdf' | 'images';
  multiple: boolean;
  samples: string[];
  howTo: [string, string, string];
  faqs: [Faq, Faq, Faq];
};

export const SAMPLE = {
  lease: '/samples/lease-14-larkspur-lane.pdf',
  invoices: '/samples/marlow-print-studio-invoices.pdf',
  handout: '/samples/tide-pools-class-handout.pdf',
  application: '/samples/rental-application.pdf',
  photo1: '/samples/tide-pool-notes-1.jpg',
  photo2: '/samples/tide-pool-notes-2.jpg',
  sketch: '/samples/tide-pool-sketch.png'
} as const;

const privacyFaq: Faq = {
  q: 'Are my files uploaded anywhere?',
  a: 'No. The file is read, changed, and saved by your browser on this device. The strip at the bottom of the workspace counts network requests made since you opened the file, and it stays at zero.'
};

export const catalog: Record<ToolId, ToolInfo> = {
  'merge-pdf': {
    id: 'merge-pdf',
    path: '/merge-pdf',
    name: 'Merge PDF',
    heading: 'Merge PDF',
    summary: 'Combine several PDFs into one, in the order you set.',
    seoTitle: 'Merge PDF files in your browser — Foliokit',
    seoDescription:
      'Combine PDFs into one file in any page order. Runs on your device: nothing is uploaded and there is no account.',
    accept: 'pdf',
    multiple: true,
    samples: [SAMPLE.lease, SAMPLE.invoices],
    howTo: [
      'Drop two or more PDFs, or press ⌘O / Ctrl+O to choose them.',
      'Drag pages into the order you want. Each file has its own colored edge, so you can tell them apart.',
      'Select Merge files, then download the combined PDF.'
    ],
    faqs: [
      {
        q: 'Do bookmarks survive the merge?',
        a: 'Yes, where the source file has them. Each file becomes a top-level bookmark and its own bookmarks sit underneath, pointing at the pages you kept.'
      },
      {
        q: 'Can I mix pages from different files?',
        a: 'Yes. All pages share one grid, so you can put page 3 of one file between two pages of another. Rotate or remove pages before merging, too.'
      },
      privacyFaq
    ]
  },
  'split-pdf': {
    id: 'split-pdf',
    path: '/split-pdf',
    name: 'Split PDF',
    heading: 'Split PDF',
    summary: 'Break a PDF into ranges, every few pages, or one file per page.',
    seoTitle: 'Split a PDF by page range — Foliokit',
    seoDescription:
      'Split a PDF by ranges like “1-3, 4, 7-end”, every N pages, or one file per page. Works offline in your browser.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.lease],
    howTo: [
      'Drop a PDF to see every page.',
      'Type ranges like “1-3, 4, 7-end”, split every few pages, or make one file per page. The grid shows where each new file starts.',
      'Select Split into files. One result downloads as a PDF; several download together as a ZIP.'
    ],
    faqs: [
      {
        q: 'How do I write page ranges?',
        a: 'Separate ranges with commas. “1-3” is pages 1 to 3, “4” is a single page, and “7-end” runs to the last page. Each range becomes its own file.'
      },
      {
        q: 'Why did I get a ZIP?',
        a: 'When a split makes more than one file, Foliokit bundles them into one ZIP so your browser asks only once. Open it to find each PDF.'
      },
      privacyFaq
    ]
  },
  'organize-pdf': {
    id: 'organize-pdf',
    path: '/organize-pdf',
    name: 'Organize PDF',
    heading: 'Organize PDF pages',
    summary: 'Reorder, rotate, delete, and insert blank pages.',
    seoTitle: 'Reorder, rotate, and delete PDF pages — Foliokit',
    seoDescription:
      'Drag PDF pages into order, rotate them, delete them, or insert blank pages, then save every change at once. No upload.',
    accept: 'pdf',
    multiple: true,
    samples: [SAMPLE.invoices],
    howTo: [
      'Drop a PDF. Every page appears as a thumbnail.',
      'Drag to reorder, press R to rotate, Delete to remove, or insert a blank page. ⌘Z / Ctrl+Z undoes any step.',
      'Select Save PDF to apply every change at once.'
    ],
    faqs: [
      {
        q: 'Does rotating a page lower its quality?',
        a: 'No. Rotation is stored as a page setting, so text and images are untouched and stay exactly as sharp.'
      },
      {
        q: 'Can I select several pages at once?',
        a: 'Click a page, then Shift-click another to select everything between them, or ⌘-click / Ctrl-click to add single pages. ⌘A / Ctrl+A selects all.'
      },
      privacyFaq
    ]
  },
  'compress-pdf': {
    id: 'compress-pdf',
    path: '/compress-pdf',
    name: 'Compress PDF',
    heading: 'Compress PDF',
    summary: 'Shrink a PDF and see the saving before you commit.',
    seoTitle: 'Compress a PDF without uploading it — Foliokit',
    seoDescription:
      'Make a PDF smaller with three levels and a live size estimate. Text stays text. Runs entirely in your browser.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.handout],
    howTo: [
      'Drop a PDF. Foliokit measures what inside it can shrink.',
      'Move between Light, Balanced, and Strong to see the estimated size and saving for each.',
      'Select Compress PDF to get the real result, then download it.'
    ],
    faqs: [
      {
        q: 'Which level should I pick?',
        a: 'Light only tidies the file, so pages look identical. Balanced re-encodes images at 150 dpi, which still prints well. Strong uses 96 dpi for the smallest file, best for email or screens.'
      },
      {
        q: 'Why is my file not getting smaller?',
        a: 'Some PDFs are already tight, such as text-only files. Foliokit never gives you a larger file; if no saving is possible it says so and keeps the original.'
      },
      privacyFaq
    ]
  },
  'pdf-to-images': {
    id: 'pdf-to-images',
    path: '/pdf-to-images',
    name: 'PDF to images',
    heading: 'PDF to images',
    summary: 'Save pages as PNG or JPEG at 72, 150, or 300 dpi.',
    seoTitle: 'Convert PDF pages to PNG or JPEG — Foliokit',
    seoDescription:
      'Turn every page, or only the pages you pick, into PNG or JPEG images at 72, 150, or 300 dpi. Nothing is uploaded.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.invoices],
    howTo: [
      'Drop a PDF.',
      'Pick PNG or JPEG and a resolution. Select pages in the grid to export only those.',
      'Select Export images. One image downloads directly; several come as a ZIP.'
    ],
    faqs: [
      {
        q: 'Which resolution should I choose?',
        a: '72 dpi is screen size, 150 dpi is good for slides and documents, and 300 dpi is print quality. Higher resolutions make larger files.'
      },
      {
        q: 'PNG or JPEG?',
        a: 'PNG keeps text and line art perfectly crisp. JPEG makes much smaller files for pages with photos or scans.'
      },
      privacyFaq
    ]
  },
  'images-to-pdf': {
    id: 'images-to-pdf',
    path: '/images-to-pdf',
    name: 'Images to PDF',
    heading: 'Images to PDF',
    summary: 'Turn JPEG, PNG, WebP, or HEIC images into one PDF.',
    seoTitle: 'Convert JPG, PNG, and HEIC images to PDF — Foliokit',
    seoDescription:
      'Combine photos and scans into one PDF with A4, Letter, or fit-to-image pages, any orientation and margin. Runs offline.',
    accept: 'images',
    multiple: true,
    samples: [SAMPLE.photo1, SAMPLE.photo2, SAMPLE.sketch],
    howTo: [
      'Drop images: JPEG, PNG, WebP, or HEIC where your browser can read it.',
      'Drag them into order and pick a page size, orientation, and margin. The grid previews each page.',
      'Select Create PDF from images, then download the PDF.'
    ],
    faqs: [
      {
        q: 'Can I use photos from my iPhone?',
        a: 'Yes. HEIC photos work in browsers that can read them, such as Safari. Elsewhere, Foliokit tells you which images it could not open.'
      },
      {
        q: 'Are my photos compressed?',
        a: 'JPEG and PNG images go into the PDF unchanged, at full resolution. Other formats are converted once, at high quality.'
      },
      privacyFaq
    ]
  },
  'add-page-numbers': {
    id: 'add-page-numbers',
    path: '/add-page-numbers',
    name: 'Page numbers',
    heading: 'Add page numbers to a PDF',
    summary: 'Number pages in any corner, with your own start and format.',
    seoTitle: 'Add page numbers to a PDF — Foliokit',
    seoDescription:
      'Number PDF pages in one of six positions, from any start number, as “1”, “Page 1”, or “1 of 12”. Skip pages you choose.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.lease],
    howTo: [
      'Drop a PDF.',
      'Choose a position, start number, format, and size. Every thumbnail previews its number.',
      'Select Add page numbers, then download the result.'
    ],
    faqs: [
      {
        q: 'Can I leave the cover page without a number?',
        a: 'Yes. Type “1” in Skip pages. Skipped pages get no number and are not counted, so the next page starts at your start number.'
      },
      {
        q: 'Will numbers sit correctly on rotated pages?',
        a: 'Yes. Positions follow the page as you see it, so a number at the bottom right stays at the bottom right even on a landscape or rotated page.'
      },
      privacyFaq
    ]
  },
  'watermark-pdf': {
    id: 'watermark-pdf',
    path: '/watermark-pdf',
    name: 'Watermark',
    heading: 'Watermark a PDF',
    summary: 'Stamp text or an image across the pages you choose.',
    seoTitle: 'Add a text or image watermark to a PDF — Foliokit',
    seoDescription:
      'Stamp “Draft”, “Confidential”, or a logo on a PDF with your own opacity, angle, and position, or tile it. No upload.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.invoices],
    howTo: [
      'Drop a PDF.',
      'Type the text or pick an image, then set opacity, angle, and position, or tile it across the page.',
      'Choose which pages get it, select Apply watermark, and download.'
    ],
    faqs: [
      {
        q: 'Can the watermark be removed later?',
        a: 'It is drawn into the page content, like printed ink, so it can’t be switched off in a viewer. Keep your original if you need a clean copy.'
      },
      {
        q: 'Can I watermark only some pages?',
        a: 'Yes. Type pages such as “2-4”, or select pages in the grid and choose Selected pages.'
      },
      privacyFaq
    ]
  },
  'sign-pdf': {
    id: 'sign-pdf',
    path: '/sign-pdf',
    name: 'Sign PDF',
    heading: 'Sign a PDF',
    summary: 'Draw, type, or drop in your signature and place it on the page.',
    seoTitle: 'Sign a PDF in your browser — Foliokit',
    seoDescription:
      'Draw, type, or upload a signature, add initials and today’s date, and place them on any page. Nothing is uploaded.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.lease],
    howTo: [
      'Drop the PDF you need to sign.',
      'Draw your signature, type it in a handwriting style, or drop an image. Add initials and the date if needed.',
      'Place each one on the page and drag the corner to resize, then select Download signed PDF.'
    ],
    faqs: [
      {
        q: 'Is this a legally binding signature?',
        a: 'Foliokit adds a visual signature, like signing on paper. Whether that is enough depends on the document and where you live; it does not add a certificate-based digital signature.'
      },
      {
        q: 'Where are my saved signatures kept?',
        a: 'Your last three signatures are saved in this browser only. Delete any of them from the signature list, or clear everything under Settings.'
      },
      privacyFaq
    ]
  },
  'fill-pdf-form': {
    id: 'fill-pdf-form',
    path: '/fill-pdf-form',
    name: 'Fill PDF form',
    heading: 'Fill in a PDF form',
    summary: 'Type into form fields, tick boxes, and flatten if you like.',
    seoTitle: 'Fill in a PDF form online, privately — Foliokit',
    seoDescription:
      'Fill text fields, checkboxes, radio buttons, and dropdowns in a PDF form, then optionally flatten it. Runs on your device.',
    accept: 'pdf',
    multiple: false,
    samples: [SAMPLE.application],
    howTo: [
      'Drop a PDF form. Foliokit lists every field it finds.',
      'Fill each field in the side panel; the field lights up on the page as you go.',
      'Choose whether to flatten, then select Download filled PDF.'
    ],
    faqs: [
      {
        q: 'What does flatten mean?',
        a: 'Flattening turns your answers into ordinary page content, so nobody can change them and every viewer shows them the same way. Leave it off if the form still needs editing.'
      },
      {
        q: 'Why are no fields found?',
        a: 'Only PDFs with built-in form fields can be filled. A scanned or printed form has no fields; use Sign PDF to place your name and the date on it instead.'
      },
      privacyFaq
    ]
  }
};

export function toolInfo(id: ToolId): ToolInfo {
  return catalog[id];
}
