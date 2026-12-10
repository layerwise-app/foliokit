/**
 * Builds the fictional sample files behind "Try with sample files":
 *
 * - lease-14-larkspur-lane.pdf      6-page lease with bookmarks
 * - marlow-print-studio-invoices.pdf 3-page invoice pack
 * - tide-pools-class-handout.pdf    12 scanned-looking image pages
 * - rental-application.pdf          1-page fillable form
 * - tide-pool-notes-1.jpg, -2.jpg, tide-pool-sketch.png (Images to PDF)
 *
 * Everything is drawn in code and deterministic. Run `pnpm samples`, or let
 * the Vite plugin regenerate them when this folder changes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage
} from '@cantoo/pdf-lib';
import jpeg from 'jpeg-js';
import opentype from 'opentype.js';
import { writeOutline, type OutlineItem } from '../../src/engine/pdf/outline.ts';
import { Raster, circle, encodePng, flatten, rng, scanLook, strokePolyline, type PathCommand, type Point } from './raster.ts';

const here = dirname(fileURLToPath(import.meta.url));
const FIXED_DATE = new Date('2026-03-02T09:30:00Z');
const INK = rgb(0.08, 0.08, 0.08);
const SOFT = rgb(0.36, 0.36, 0.33);
const RULE = rgb(0.78, 0.78, 0.74);

function stamp(doc: PDFDocument, title: string, author: string) {
  doc.setTitle(title);
  doc.setAuthor(author);
  doc.setProducer('Foliokit sample generator');
  doc.setCreator('Foliokit');
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// ---------------------------------------------------------------------------
// Lease

const LEASE_SECTIONS: { title: string; body: string[] }[] = [
  {
    title: '1. Parties',
    body: [
      'This Residential Lease Agreement (the “Lease”) is made on March 2, 2026, between Harbor & Pine Property Co., a property management company with offices at 210 Wharf Street, Port Alder (the “Landlord”), and Robin Okafor (the “Tenant”).',
      'Landlord and Tenant agree to the terms below. Each person signing this Lease as Tenant is responsible for all of its obligations.'
    ]
  },
  {
    title: '2. Premises',
    body: [
      'Landlord rents to Tenant the house at 14 Larkspur Lane, Port Alder (the “Premises”), including the attached garage, the rear garden, and the appliances listed in Schedule C: refrigerator, range, dishwasher, washer, and dryer.',
      'Tenant has inspected the Premises and accepts them in their present condition, except for items noted on the move-in checklist signed by both parties.'
    ]
  },
  {
    title: '3. Term',
    body: [
      'The Lease begins on April 1, 2026 and ends on March 31, 2027. After that date it continues month to month unless either party gives at least 30 days’ written notice.',
      'If the Premises are not ready on the start date, rent is reduced day for day until they are, and Tenant may cancel this Lease if they are not ready within 14 days.'
    ]
  },
  {
    title: '4. Rent',
    body: [
      'Monthly rent is $2,150, due on the first day of each month. Rent may be paid by bank transfer to the account Landlord names in writing, or by check delivered to Landlord’s office.',
      'Rent received after the fifth day of the month carries a late fee of $50. A returned payment carries a fee of $35 and must be replaced with certified funds.'
    ]
  },
  {
    title: '5. Security deposit',
    body: [
      'Tenant pays a security deposit of $2,150 on signing. Landlord holds it in a separate account and returns it, less any lawful deductions with an itemized list, within 21 days after Tenant moves out and returns all keys.',
      'The deposit may not be used by Tenant as the last month’s rent.'
    ]
  },
  {
    title: '6. Utilities and services',
    body: [
      'Tenant pays for electricity, gas, internet, and garbage collection. Landlord pays for water, sewer, and quarterly gutter cleaning. Tenant will place utilities in Tenant’s name from the start date.'
    ]
  },
  {
    title: '7. Use and occupancy',
    body: [
      'The Premises are to be used only as a private home for Tenant and the occupants listed on the rental application. Guests staying longer than 14 days in a six-month period need Landlord’s written consent.',
      'Tenant will follow local noise and parking rules and will not use the Premises for any unlawful purpose.'
    ]
  },
  {
    title: '8. Maintenance and repairs',
    body: [
      'Tenant will keep the Premises clean and safe, replace light bulbs and smoke-alarm batteries, and water the garden between May and September.',
      'Tenant will report needed repairs promptly in writing. Landlord will make repairs to the structure, plumbing, heating, and electrical systems within a reasonable time, and emergency repairs within 24 hours.',
      'Tenant will not paint, drill large holes, or change locks without Landlord’s written consent, which will not be unreasonably withheld.'
    ]
  },
  {
    title: '9. Pets',
    body: [
      'One cat or one dog under 40 pounds is allowed with a pet agreement and an additional deposit of $300. Tenant is responsible for any damage caused by the pet and for keeping the garden free of pet waste.'
    ]
  },
  {
    title: '10. Landlord’s entry',
    body: [
      'Landlord may enter the Premises to make repairs, show them to prospective tenants or buyers, or inspect them, after giving at least 24 hours’ written notice, between 9 a.m. and 6 p.m. on weekdays. Notice is not needed in an emergency.'
    ]
  },
  {
    title: '11. Insurance',
    body: [
      'Landlord insures the building. Tenant is encouraged to carry renter’s insurance for personal belongings and liability; Landlord’s insurance does not cover Tenant’s property.'
    ]
  },
  {
    title: '12. Moving out',
    body: [
      'At the end of the Lease, Tenant will return the Premises clean and in the same condition as at move-in, except for normal wear and tear, and return all keys and garage openers.',
      'Tenant may end the Lease early with 60 days’ written notice and a fee equal to one month’s rent, or by finding a replacement tenant approved by Landlord.'
    ]
  },
  {
    title: '13. Notices',
    body: [
      'Notices must be in writing and delivered by hand, by mail, or by email. Landlord: Harbor & Pine Property Co., 210 Wharf Street, Port Alder, leasing@harborandpine.example. Tenant: at the Premises, or robin.okafor@example.com.'
    ]
  },
  {
    title: '14. Entire agreement',
    body: [
      'This Lease, its schedules, and the move-in checklist are the whole agreement between the parties. Changes must be in writing and signed by both parties. If any part of this Lease is found unenforceable, the rest remains in effect.'
    ]
  }
];

async function makeLease(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stamp(doc, 'Residential Lease — 14 Larkspur Lane', 'Harbor & Pine Property Co.');
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612;
  const H = 792;
  const M = 72;
  const textWidth = W - M * 2;
  const pages: PDFPage[] = [];
  const bookmarks: OutlineItem[] = [];

  const header = (page: PDFPage) => {
    page.drawText('HARBOR & PINE', { x: M, y: H - 46, size: 9, font: sansBold, color: INK });
    page.drawText('PROPERTY CO.', { x: M + sansBold.widthOfTextAtSize('HARBOR & PINE ', 9), y: H - 46, size: 9, font: sans, color: SOFT });
    const right = 'Residential Lease · 14 Larkspur Lane';
    page.drawText(right, { x: W - M - sans.widthOfTextAtSize(right, 9), y: H - 46, size: 9, font: sans, color: SOFT });
    page.drawLine({ start: { x: M, y: H - 54 }, end: { x: W - M, y: H - 54 }, thickness: 0.6, color: RULE });
  };
  const footer = (page: PDFPage) => {
    page.drawLine({ start: { x: M, y: 58 }, end: { x: W - M, y: 58 }, thickness: 0.6, color: RULE });
    page.drawText('Landlord initials ______    Tenant initials ______', { x: M, y: 42, size: 8.5, font: sans, color: SOFT });
  };

  let page = doc.addPage([W, H]);
  pages.push(page);
  header(page);
  footer(page);
  let y = H - 104;
  page.drawText('Residential Lease Agreement', { x: M, y, size: 22, font: sansBold, color: INK });
  y -= 24;
  page.drawText('14 Larkspur Lane, Port Alder', { x: M, y, size: 12, font: sans, color: SOFT });
  y -= 34;

  for (const section of LEASE_SECTIONS) {
    const blocks = section.body.map((p) => wrap(p, serif, 11, textWidth));
    const needed = 26 + blocks.reduce((s, b) => s + b.length * 15 + 8, 0);
    if (y - Math.min(needed, 26 + blocks[0].length * 15) < 84) {
      page = doc.addPage([W, H]);
      pages.push(page);
      header(page);
      footer(page);
      y = H - 96;
    }
    bookmarks.push({ title: section.title, page: page.ref, children: [] });
    page.drawText(section.title, { x: M, y, size: 11.5, font: sansBold, color: INK });
    y -= 20;
    for (const lines of blocks) {
      for (const line of lines) {
        if (y < 84) {
          page = doc.addPage([W, H]);
          pages.push(page);
          header(page);
          footer(page);
          y = H - 96;
        }
        page.drawText(line, { x: M, y, size: 11, font: serif, color: INK });
        y -= 15;
      }
      y -= 8;
    }
    y -= 10;
  }

  // Schedules fill the pages between the terms and the signature page.
  const newPage = (title: string) => {
    page = doc.addPage([W, H]);
    pages.push(page);
    header(page);
    footer(page);
    bookmarks.push({ title, page: page.ref, children: [] });
    y = H - 110;
    page.drawText(title, { x: M, y, size: 16, font: sansBold, color: INK });
    y -= 30;
  };
  const row = (cells: string[], xs: number[], bold = false) => {
    cells.forEach((c, i) => page.drawText(c, { x: M + xs[i], y, size: 10, font: bold ? sansBold : serif, color: INK }));
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: RULE });
    y -= 14;
  };

  newPage('Schedule A — Rent schedule');
  for (const line of wrap('Rent is due on the first day of each month. Payments received after the fifth day carry a $75 late fee.', serif, 11, textWidth)) {
    page.drawText(line, { x: M, y, size: 11, font: serif, color: INK });
    y -= 15;
  }
  y -= 14;
  const months = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
  row(['Payment', 'Due date', 'Rent', 'Paid on', 'Received by'], [0, 70, 210, 290, 380], true);
  months.forEach((m, i) => row([String(i + 1), `${m} 1, ${i < 9 ? 2026 : 2027}`, '$2,195.00', '__________', '______________'], [0, 70, 210, 290, 380]));

  newPage('Schedule B — Move-in checklist');
  for (const line of wrap('Tenant and Landlord walk through the home together on move-in day and note the condition of each item. Use G for good, F for fair, and P for poor.', serif, 11, textWidth)) {
    page.drawText(line, { x: M, y, size: 11, font: serif, color: INK });
    y -= 15;
  }
  y -= 14;
  row(['Room', 'Item', 'Condition', 'Notes'], [0, 110, 260, 330], true);
  const checklist: [string, string][] = [
    ['Entry', 'Door, locks, and keys'], ['Entry', 'Floor and walls'], ['Living room', 'Windows and screens'], ['Living room', 'Carpet'],
    ['Kitchen', 'Range and oven'], ['Kitchen', 'Refrigerator'], ['Kitchen', 'Sink and faucet'], ['Bedroom 1', 'Closet doors'],
    ['Bedroom 2', 'Ceiling fan'], ['Bathroom', 'Tub and shower'], ['Bathroom', 'Toilet'], ['Garage', 'Door opener'], ['Garden', 'Fence and gate']
  ];
  for (const [room, item] of checklist) row([room, item, 'G  F  P', '______________________'], [0, 110, 260, 330]);

  // Signature page.
  page = doc.addPage([W, H]);
  pages.push(page);
  header(page);
  footer(page);
  bookmarks.push({ title: 'Signatures', page: page.ref, children: [] });
  y = H - 110;
  page.drawText('Signatures', { x: M, y, size: 18, font: sansBold, color: INK });
  y -= 28;
  for (const line of wrap(
    'By signing below, Landlord and Tenant agree to every term of this Lease, including its schedules. Each party receives a signed copy.',
    serif,
    11,
    textWidth
  )) {
    page.drawText(line, { x: M, y, size: 11, font: serif, color: INK });
    y -= 15;
  }
  y -= 40;
  const sigBlock = (label: string, name: string) => {
    page.drawLine({ start: { x: M, y }, end: { x: M + 280, y }, thickness: 0.8, color: INK });
    page.drawLine({ start: { x: M + 320, y }, end: { x: W - M, y }, thickness: 0.8, color: INK });
    page.drawText(`${label} signature`, { x: M, y: y - 14, size: 9, font: sans, color: SOFT });
    page.drawText('Date', { x: M + 320, y: y - 14, size: 9, font: sans, color: SOFT });
    page.drawText(name, { x: M, y: y - 28, size: 10, font: sans, color: INK });
    y -= 110;
  };
  sigBlock('Landlord', 'Harbor & Pine Property Co., by Dana Whitlow, Leasing Manager');
  sigBlock('Tenant', 'Robin Okafor');

  y -= 10;
  page.drawText('Schedule C — Appliances', { x: M, y, size: 11.5, font: sansBold, color: INK });
  y -= 20;
  for (const item of ['Refrigerator (stainless, 2022)', 'Gas range and oven', 'Dishwasher', 'Front-load washer and dryer', 'Garage door opener, 2 remotes']) {
    page.drawText(`·  ${item}`, { x: M, y, size: 11, font: serif, color: INK });
    y -= 15;
  }

  writeOutline(doc, bookmarks);
  return doc.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------------------
// Invoices

function proofImage(seed: number): Uint8Array {
  const width = 960;
  const height = 640;
  const r = new Raster(width, height, [236, 228, 214]);
  const random = rng(seed);
  // A poster proof: sun, layered hills, and a headline band.
  r.fillPolygons([circle(690, 230, 120, 96)], [233, 110, 64]);
  const hill = (base: number, amp: number, color: [number, number, number], phase: number) => {
    const pts: Point[] = [[0, height]];
    for (let x = 0; x <= width; x += 8) pts.push([x, base + Math.sin(x / 140 + phase) * amp + Math.sin(x / 47 + phase * 2) * amp * 0.25]);
    pts.push([width, height]);
    r.fillPolygons([pts], color);
  };
  hill(390, 40, [93, 128, 112], 0.4);
  hill(450, 34, [52, 88, 80], 1.7);
  hill(520, 26, [26, 51, 52], 3.1);
  r.fillPolygons([[[60, 70], [420, 70], [420, 150], [60, 150]]], [24, 32, 36]);
  for (let i = 0; i < width * height; i++) {
    const n = (random() - 0.5) * 18;
    for (let c = 0; c < 3; c++) r.data[i * 3 + c] = Math.max(0, Math.min(255, r.data[i * 3 + c] + n));
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = r.data[i * 3];
    rgba[i * 4 + 1] = r.data[i * 3 + 1];
    rgba[i * 4 + 2] = r.data[i * 3 + 2];
    rgba[i * 4 + 3] = 255;
  }
  return jpeg.encode({ data: rgba, width, height }, 90).data;
}

async function makeInvoices(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stamp(doc, 'Invoices — Marlow Print Studio', 'Marlow Print Studio');
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const proof = await doc.embedJpg(proofImage(7));
  const W = 595.28;
  const H = 841.89;
  const M = 56;

  const invoices = [
    {
      no: 'MPS-2041',
      date: 'February 3, 2026',
      client: ['Quayside Bakery', '8 Harbour Row', 'Port Alder'],
      items: [
        ['Menu cards, A5, 350gsm uncoated', '400', '0.62'],
        ['Window decal, 900 × 600 mm', '2', '48.00'],
        ['Loyalty stamp cards, letterpress', '1,000', '0.21'],
        ['Design adjustments (hours)', '1.5', '55.00']
      ]
    },
    {
      no: 'MPS-2042',
      date: 'February 11, 2026',
      client: ['Fernhill Library Friends', '41 Orchard Street', 'Fernhill'],
      items: [
        ['Poster, “Night of Stories”, A2 giclée', '30', '9.80'],
        ['Bookmarks, two-sided, 50 × 180 mm', '2,500', '0.09'],
        ['Proof print and colour match', '1', '25.00']
      ],
      proof: true
    },
    {
      no: 'MPS-2043',
      date: 'February 24, 2026',
      client: ['Otter & Vale Architects', 'Studio 3, The Ropeworks', 'Port Alder'],
      items: [
        ['Presentation boards, A1 foam-backed', '6', '38.50'],
        ['Bound reports, 64 pp, lay-flat', '12', '22.40'],
        ['Business cards, duplexed 700gsm', '500', '0.34'],
        ['Same-day turnaround', '1', '40.00']
      ]
    }
  ];

  for (const inv of invoices) {
    const page = doc.addPage([W, H]);
    // Studio mark: a folded sheet.
    page.drawRectangle({ x: M, y: H - 92, width: 30, height: 36, color: rgb(0.11, 0.24, 0.42) });
    page.drawSvgPath('M 0 0 L 12 0 L 0 12 Z', { x: M + 18, y: H - 56, color: rgb(0.93, 0.62, 0.3) });
    page.drawText('Marlow Print Studio', { x: M + 42, y: H - 72, size: 15, font: bold, color: INK });
    page.drawText('Letterpress · Risograph · Digital', { x: M + 42, y: H - 88, size: 9, font: sans, color: SOFT });
    page.drawText('INVOICE', { x: W - M - bold.widthOfTextAtSize('INVOICE', 22), y: H - 78, size: 22, font: bold, color: INK });

    let y = H - 140;
    page.drawText('Billed to', { x: M, y, size: 9, font: sans, color: SOFT });
    page.drawText('Invoice', { x: 340, y, size: 9, font: sans, color: SOFT });
    page.drawText(inv.no, { x: 420, y, size: 10, font: mono, color: INK });
    y -= 16;
    inv.client.forEach((line, i) => page.drawText(line, { x: M, y: y - i * 14, size: 11, font: i === 0 ? bold : sans, color: INK }));
    page.drawText('Date', { x: 340, y, size: 9, font: sans, color: SOFT });
    page.drawText(inv.date, { x: 420, y, size: 10, font: sans, color: INK });
    page.drawText('Due', { x: 340, y: y - 14, size: 9, font: sans, color: SOFT });
    page.drawText('30 days', { x: 420, y: y - 14, size: 10, font: sans, color: INK });

    y -= 80;
    const cols = [M, 340, 410, W - M];
    page.drawRectangle({ x: M, y: y - 6, width: W - M * 2, height: 22, color: rgb(0.95, 0.94, 0.91) });
    page.drawText('Description', { x: M + 8, y, size: 9, font: bold, color: INK });
    page.drawText('Qty', { x: cols[1], y, size: 9, font: bold, color: INK });
    page.drawText('Unit', { x: cols[2], y, size: 9, font: bold, color: INK });
    page.drawText('Amount', { x: cols[3] - 8 - bold.widthOfTextAtSize('Amount', 9), y, size: 9, font: bold, color: INK });
    y -= 28;
    let subtotal = 0;
    for (const [desc, qty, unit] of inv.items) {
      const amount = Number(qty.replace(',', '')) * Number(unit);
      subtotal += amount;
      page.drawText(desc, { x: M + 8, y, size: 10, font: sans, color: INK });
      page.drawText(qty, { x: cols[1], y, size: 10, font: mono, color: INK });
      page.drawText(unit, { x: cols[2], y, size: 10, font: mono, color: INK });
      const a = amount.toFixed(2);
      page.drawText(a, { x: cols[3] - 8 - mono.widthOfTextAtSize(a, 10), y, size: 10, font: mono, color: INK });
      page.drawLine({ start: { x: M, y: y - 9 }, end: { x: W - M, y: y - 9 }, thickness: 0.5, color: RULE });
      y -= 26;
    }
    const tax = subtotal * 0.08;
    y -= 6;
    for (const [label, value, strong] of [
      ['Subtotal', subtotal, false],
      ['Tax 8%', tax, false],
      ['Total due', subtotal + tax, true]
    ] as const) {
      const v = `$${value.toFixed(2)}`;
      page.drawText(label, { x: 380, y, size: strong ? 11 : 10, font: strong ? bold : sans, color: INK });
      page.drawText(v, { x: cols[3] - 8 - mono.widthOfTextAtSize(v, strong ? 11 : 10), y, size: strong ? 11 : 10, font: mono, color: INK });
      y -= 18;
    }

    if ('proof' in inv) {
      y -= 30;
      page.drawText('Approved proof', { x: M, y, size: 9, font: sans, color: SOFT });
      const w = 300;
      const h = (w * proof.height) / proof.width;
      page.drawImage(proof, { x: M, y: y - 12 - h, width: w, height: h });
      page.drawRectangle({ x: M, y: y - 12 - h, width: w, height: h, borderColor: RULE, borderWidth: 0.5 });
    }

    page.drawLine({ start: { x: M, y: 96 }, end: { x: W - M, y: 96 }, thickness: 0.6, color: RULE });
    page.drawText('Marlow Print Studio · 19 Tannery Lane, Port Alder · hello@marlowprint.example', { x: M, y: 78, size: 8.5, font: sans, color: SOFT });
    page.drawText('Bank transfer: Port Alder Credit Union · Sort 40-19-22 · Account 50918274 · Reference the invoice number.', { x: M, y: 64, size: 8.5, font: sans, color: SOFT });
  }
  return doc.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------------------
// Rental application (fillable)

async function makeApplication(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stamp(doc, 'Rental Application — Harbor & Pine Property Co.', 'Harbor & Pine Property Co.');
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612;
  const H = 792;
  const M = 54;
  const page = doc.addPage([W, H]);
  const form = doc.getForm();
  const label = (text: string, x: number, y: number) => page.drawText(text, { x, y, size: 8.5, font: sans, color: SOFT });
  const tooltip = (field: { acroField: { dict: { set(k: PDFName, v: PDFHexString): void } } }, text: string) =>
    field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(text));
  const box = { borderColor: rgb(0.7, 0.7, 0.66), borderWidth: 0.8, backgroundColor: rgb(0.98, 0.98, 0.97), textColor: INK };

  page.drawText('HARBOR & PINE PROPERTY CO.', { x: M, y: H - 56, size: 9, font: bold, color: SOFT });
  page.drawText('Rental Application', { x: M, y: H - 84, size: 22, font: bold, color: INK });
  page.drawText('14 Larkspur Lane, Port Alder · $2,150 per month · Available April 1, 2026', { x: M, y: H - 104, size: 10, font: sans, color: SOFT });
  page.drawLine({ start: { x: M, y: H - 118 }, end: { x: W - M, y: H - 118 }, thickness: 0.6, color: RULE });

  const text = (name: string, tip: string, x: number, y: number, width: number, height = 20, multiline = false) => {
    label(tip, x, y + height + 5);
    const f = form.createTextField(name);
    tooltip(f, tip);
    if (multiline) f.enableMultiline();
    f.addToPage(page, { x, y, width, height, ...box, font: sans });
    f.setFontSize(10);
    return f;
  };

  let y = H - 168;
  page.drawText('About you', { x: M, y: y + 32, size: 11, font: bold, color: INK });
  y -= 14;
  text('applicant.fullName', 'Full name', M, y, 300);
  text('applicant.birthDate', 'Date of birth', M + 320, y, W - M * 2 - 320);
  y -= 46;
  text('applicant.phone', 'Phone', M, y, 220);
  text('applicant.email', 'Email', M + 240, y, W - M * 2 - 240);
  y -= 66;
  text('applicant.currentAddress', 'Current address', M, y, W - M * 2, 40, true);
  y -= 46;

  page.drawText('Your move', { x: M, y: y - 4, size: 11, font: bold, color: INK });
  y -= 50;
  text('move.date', 'Preferred move-in date', M, y, 170);
  label('Number of occupants', M + 190, y + 25);
  const occupants = form.createDropdown('move.occupants');
  tooltip(occupants, 'Number of occupants');
  occupants.addOptions(['1', '2', '3', '4', '5', '6']);
  occupants.select('1');
  occupants.addToPage(page, { x: M + 190, y, width: 110, height: 20, ...box, font: sans });
  label('Pets', M + 320, y + 25);
  const pets = form.createRadioGroup('move.pets');
  tooltip(pets, 'Pets');
  const petOptions = ['None', 'Cat', 'Dog', 'Other'];
  petOptions.forEach((opt, i) => {
    const x = M + 320 + i * 58;
    pets.addOptionToPage(opt, page, { x, y: y + 3, width: 13, height: 13, ...box });
    page.drawText(opt, { x: x + 17, y: y + 6, size: 9.5, font: sans, color: INK });
  });
  pets.select('None');
  y -= 50;

  page.drawText('Income', { x: M, y: y - 4, size: 11, font: bold, color: INK });
  y -= 50;
  text('income.employer', 'Employer', M, y, 300);
  text('income.monthly', 'Monthly income before tax', M + 320, y, W - M * 2 - 320);
  y -= 50;

  page.drawText('Consents', { x: M, y: y - 4, size: 11, font: bold, color: INK });
  y -= 28;
  const check = (name: string, tip: string, sentence: string) => {
    const c = form.createCheckBox(name);
    tooltip(c, tip);
    c.addToPage(page, { x: M, y, width: 13, height: 13, ...box });
    page.drawText(sentence, { x: M + 22, y: y + 3, size: 9.5, font: sans, color: INK });
    y -= 22;
  };
  check('consent.creditCheck', 'I authorize a credit and reference check', 'I authorize Harbor & Pine Property Co. to run a credit and reference check.');
  check('consent.petPolicy', 'I have read the pet policy', 'I have read the pet policy in section 9 of the lease.');
  check('consent.truthful', 'The information is true', 'The information on this application is true and complete.');

  y -= 34;
  page.drawLine({ start: { x: M, y }, end: { x: M + 300, y }, thickness: 0.8, color: INK });
  page.drawLine({ start: { x: M + 340, y }, end: { x: W - M, y }, thickness: 0.8, color: INK });
  label('Applicant signature', M, y - 13);
  label('Date', M + 340, y - 13);

  page.drawText('Return to leasing@harborandpine.example or 210 Wharf Street, Port Alder. A $40 application fee applies per adult.', {
    x: M,
    y: 46,
    size: 8.5,
    font: sans,
    color: SOFT
  });
  return doc.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------------------
// Tide pool handout (scanned image pages)

const HANDOUT: { heading: string; paragraphs: string[]; drawing?: 'zones' | 'anemone' | 'star' | 'mussel' | 'crab' | 'kelp'; lines?: number }[] = [
  {
    heading: 'TIDE POOLS OF THE ROCKY SHORE',
    paragraphs: [
      'Marine Science 7 - Unit 4 handout. Read before our field morning at Gull Point on Thursday. Bring this packet, a pencil, and shoes that can get wet.',
      'Twice a day the ocean rises and falls along the shore. When the water pulls back, pockets of seawater stay behind between the rocks. These are tide pools, and they hold some of the toughest animals on Earth.'
    ],
    drawing: 'zones'
  },
  {
    heading: '1. WHY TIDES HAPPEN',
    paragraphs: [
      'The Moon pulls on the ocean. The side of Earth facing the Moon feels the strongest pull, and the water there bulges outward. A second bulge forms on the far side. As Earth turns, each beach passes through both bulges, so most shores get two high tides and two low tides each day.',
      'Tides are highest and lowest a few days after the full moon and the new moon, when the Sun and Moon pull in a line. These are called spring tides. The best tide pooling happens on the lowest spring tides.'
    ],
    lines: 4
  },
  {
    heading: '2. THE ZONES',
    paragraphs: [
      'The rocky shore is divided into bands. The SPLASH ZONE is only wet from spray. The HIGH ZONE is underwater only at the highest tides. The MIDDLE ZONE is covered and uncovered every day. The LOW ZONE is exposed only on the lowest tides.',
      'Each zone has its own animals. Animals higher up must survive heat, wind, and fresh rain. Animals lower down face more predators but stay wet.'
    ],
    drawing: 'zones'
  },
  {
    heading: '3. SEA ANEMONES',
    paragraphs: [
      'Anemones look like flowers but they are animals, related to jellyfish. Their tentacles carry stinging cells that catch small fish and shrimp. When the tide goes out, many anemones pull in their tentacles and close up like a squishy button to keep from drying out.',
      'The giant green anemone gets its color from tiny algae that live inside it. Do not poke anemones. Look, sketch, and move on.'
    ],
    drawing: 'anemone'
  },
  {
    heading: '4. SEA STARS',
    paragraphs: [
      'Sea stars have no brain and no blood. They move on hundreds of tube feet, each one a tiny water-powered suction cup. A sea star eats a mussel by pulling its shell open a crack and pushing its own stomach inside.',
      'If a sea star loses an arm, it can grow a new one. Count the arms on every star you find and record the colors you see.'
    ],
    drawing: 'star'
  },
  {
    heading: '5. MUSSELS AND BARNACLES',
    paragraphs: [
      'Mussels hold onto rock with strong threads called byssal threads. They filter seawater for food, cleaning many liters a day. Barnacles are actually crustaceans, like crabs. They glue their heads to the rock and kick food into their mouths with feathery legs.',
      'Both close up tight at low tide, trapping a little seawater inside to stay alive until the water returns.'
    ],
    drawing: 'mussel'
  },
  {
    heading: '6. HERMIT CRABS',
    paragraphs: [
      'A hermit crab has a soft, curled abdomen and borrows empty snail shells for protection. As it grows it must find a bigger shell, and crabs sometimes line up by size to trade shells in a chain.',
      'If you pick up a shell and it is heavy, a crab is probably home. Put it back exactly where you found it, in the water.'
    ],
    drawing: 'crab'
  },
  {
    heading: '7. FISH IN THE POOLS',
    paragraphs: [
      'Tidepool sculpins are small fish with big heads that rest on the bottom, colored like the rocks around them. Many sculpins can find their way back to the same pool after high tide.',
      'Pricklebacks and gunnels are long and thin, like eels, and hide under rocks and seaweed. Watch for quick movement, then wait - they usually settle again.'
    ],
    lines: 3
  },
  {
    heading: '8. SEAWEEDS',
    paragraphs: [
      'Seaweeds are algae, not plants. They have no roots; a holdfast grips the rock instead. Green, red, and brown algae live at different depths, because each color captures a different part of the sunlight that reaches through water.',
      'Kelp forests grow just beyond the low zone. Bits of kelp wash into the pools and feed snails, crabs, and urchins.'
    ],
    drawing: 'kelp'
  },
  {
    heading: '9. FIELD MORNING RULES',
    paragraphs: [
      'Stay with your group and always face the ocean. Waves can surprise you. Step on bare rock, not on animals or seaweed, which is slippery and alive.',
      'Touch gently with one wet finger. Never pull an animal off a rock. Leave every rock the way you found it, turned back over slowly. Take only photos and notes.'
    ],
    lines: 5
  },
  {
    heading: '10. VOCABULARY',
    paragraphs: [
      'INTERTIDAL: the shore between high and low tide.  HOLDFAST: the part of a seaweed that grips the rock.  TUBE FEET: small water-filled feet of sea stars and urchins.  BYSSAL THREADS: strong threads mussels use to anchor.  SPRING TIDE: the biggest tides of the month.  ADAPTATION: a feature that helps a living thing survive where it lives.'
    ],
    lines: 4
  },
  {
    heading: '11. QUESTIONS FOR YOUR NOTEBOOK',
    paragraphs: [
      '1. Which zone had the most kinds of animals? Why do you think so?  2. Describe one adaptation that helps an animal survive low tide.  3. Draw one animal from each zone and label it.  4. What would happen to the pools if the mussels disappeared?'
    ],
    lines: 9
  }
];

function drawText(r: Raster, font: opentype.Font, text: string, x: number, y: number, size: number, color: [number, number, number] = [28, 28, 30]) {
  const path = font.getPath(text, x, y, size);
  r.fillPolygons(flatten(path.commands as PathCommand[], 5), color);
}

function wrapPx(font: opentype.Font, text: string, size: number, width: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.getAdvanceWidth(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawFigure(r: Raster, kind: NonNullable<(typeof HANDOUT)[number]['drawing']>, x: number, y: number, w: number, h: number, seed: number, font: opentype.Font) {
  const ink: [number, number, number] = [36, 36, 40];
  const random = rng(seed);
  const pen = (pts: Point[], width = 3) => r.fillPolygons(strokePolyline(pts, width), ink);
  pen([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], 2);
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (kind === 'zones') {
    const bands = ['SPLASH', 'HIGH', 'MIDDLE', 'LOW'];
    bands.forEach((label, i) => {
      const by = y + ((i + 1) * h) / 5;
      const pts: Point[] = [];
      for (let px = x + 10; px <= x + w - 10; px += 12) pts.push([px, by + Math.sin(px / 30 + i) * 6]);
      pen(pts, 2.5);
      drawText(r, font, `${label} ZONE`, x + 22, by - 12, 22);
    });
    // A rock profile.
    const rock: Point[] = [[x + w * 0.55, y + h], [x + w * 0.62, y + h * 0.35], [x + w * 0.74, y + h * 0.22], [x + w * 0.86, y + h * 0.4], [x + w * 0.95, y + h]];
    r.fillPolygons([rock], [120, 118, 112], 0.55);
  } else if (kind === 'anemone') {
    r.fillPolygons([circle(cx, cy + 40, 70, 60)], [70, 110, 90], 0.5);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const len = 80 + random() * 40;
      const pts: Point[] = [];
      for (let t = 0; t <= 1; t += 0.1) pts.push([cx + Math.cos(a) * (70 + len * t) + Math.sin(t * 6 + i) * 6, cy + 40 + Math.sin(a) * (40 + len * t * 0.7)]);
      pen(pts, 3.5);
    }
  } else if (kind === 'star') {
    const pts: Point[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? Math.min(w, h) * 0.42 : Math.min(w, h) * 0.17;
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
    }
    r.fillPolygons([pts], [196, 104, 70], 0.75);
    pen([...pts, pts[0]], 3);
    for (let i = 0; i < 60; i++) r.fillPolygons([circle(cx + (random() - 0.5) * w * 0.5, cy + (random() - 0.5) * h * 0.5, 3, 8)], ink, 0.5);
  } else if (kind === 'mussel') {
    for (let k = 0; k < 4; k++) {
      const mx = x + w * (0.2 + k * 0.2);
      const my = cy + (k % 2 ? -20 : 25);
      const shell: Point[] = Array.from({ length: 40 }, (_, i) => {
        const a = (i / 40) * Math.PI * 2;
        return [mx + Math.cos(a) * 34, my + Math.sin(a) * 70 * (0.7 + 0.3 * Math.cos(a))] as Point;
      });
      r.fillPolygons([shell], [40, 44, 70], 0.8);
    }
  } else if (kind === 'crab') {
    r.fillPolygons([circle(cx, cy, 60, 48)], [180, 120, 80], 0.7);
    for (let i = 0; i < 8; i++) {
      const side = i < 4 ? -1 : 1;
      const k = i % 4;
      pen([[cx + side * 50, cy - 20 + k * 16], [cx + side * 100, cy - 40 + k * 22], [cx + side * 130, cy + k * 26]], 5);
    }
    pen([[cx - 30, cy - 50], [cx - 60, cy - 110]], 6);
    pen([[cx + 30, cy - 50], [cx + 60, cy - 110]], 6);
    r.fillPolygons([circle(cx - 62, cy - 116, 18, 20), circle(cx + 62, cy - 116, 18, 20)], [180, 120, 80], 0.9);
  } else if (kind === 'kelp') {
    for (let k = 0; k < 5; k++) {
      const base = x + w * (0.15 + k * 0.17);
      const pts: Point[] = [];
      for (let t = 0; t <= 1; t += 0.05) pts.push([base + Math.sin(t * 7 + k) * 22, y + h - 10 - t * (h - 30)]);
      pen(pts, 5);
      for (let t = 0.2; t < 1; t += 0.2) {
        const p = pts[Math.floor(t * (pts.length - 1))];
        const blade: Point[] = Array.from({ length: 24 }, (_, i) => {
          const a = (i / 24) * Math.PI * 2;
          return [p[0] + 26 + Math.cos(a) * 26, p[1] + Math.sin(a) * 8] as Point;
        });
        r.fillPolygons([blade], [90, 110, 50], 0.6);
      }
    }
  }
}

function renderHandoutPage(index: number, dpi: number, font: opentype.Font, bold: opentype.Font): Raster {
  const W = Math.round(8.5 * dpi);
  const H = Math.round(11 * dpi);
  const r = new Raster(W, H, [252, 251, 247]);
  const px = (inches: number) => inches * dpi;
  const page = HANDOUT[index];
  const left = px(0.9);
  const width = W - left * 2;
  drawText(r, font, 'MARINE SCIENCE 7 - UNIT 4 - TIDE POOLS', left, px(0.65), px(0.12), [90, 90, 92]);
  const pageLabel = `p. ${index + 1} / ${HANDOUT.length}`;
  drawText(r, font, pageLabel, W - left - font.getAdvanceWidth(pageLabel, px(0.12)), px(0.65), px(0.12), [90, 90, 92]);
  let y = px(1.25);
  const headingSize = index === 0 ? px(0.3) : px(0.2);
  for (const line of wrapPx(bold, page.heading, headingSize, width)) {
    drawText(r, bold, line, left, y, headingSize);
    y += headingSize * 1.35;
  }
  y += px(0.15);
  const bodySize = px(0.145);
  for (const paragraph of page.paragraphs) {
    for (const line of wrapPx(font, paragraph, bodySize, width)) {
      drawText(r, font, line, left, y, bodySize);
      y += bodySize * 1.55;
    }
    y += bodySize * 0.8;
  }
  if (page.drawing) {
    y += px(0.2);
    drawFigure(r, page.drawing, left, y, width, px(3.2), index * 31 + 5, font);
    y += px(3.5);
  }
  const lines = page.lines ?? 2;
  y += px(0.2);
  drawText(r, bold, 'NOTES', left, y, bodySize);
  y += px(0.35);
  for (let i = 0; i < lines && y < H - px(0.9); i++) {
    r.fillPolygons(strokePolyline([[left, y], [W - left, y]], 1.4), [120, 120, 125]);
    y += px(0.36);
  }
  return r;
}

function rasterToRgba(r: Raster) {
  const rgba = new Uint8Array(r.width * r.height * 4);
  for (let i = 0; i < r.width * r.height; i++) {
    rgba[i * 4] = r.data[i * 3];
    rgba[i * 4 + 1] = r.data[i * 3 + 1];
    rgba[i * 4 + 2] = r.data[i * 3 + 2];
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

async function makeHandout(font: opentype.Font, bold: opentype.Font): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stamp(doc, 'Tide Pools of the Rocky Shore — class handout (scan)', 'Marine Science 7');
  const dpi = 170;
  const angles = [0.6, -0.9, 0.4, -0.5, 1.1, -0.3, 0.8, -1.2, 0.2, -0.7, 0.9, -0.4];
  for (let i = 0; i < HANDOUT.length; i++) {
    const clean = renderHandoutPage(i, dpi, font, bold);
    const scanned = scanLook(clean, angles[i % angles.length], 1000 + i);
    const jpg = jpeg.encode({ data: rasterToRgba(scanned), width: scanned.width, height: scanned.height }, 86).data;
    const image = await doc.embedJpg(jpg);
    const page = doc.addPage([612, 792]);
    page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
  }
  return doc.save({ useObjectStreams: true });
}

function makePhoto(index: number, font: opentype.Font, bold: opentype.Font, angle: number, seed: number): Uint8Array {
  // A phone photo of a handout page on a dark desk.
  const page = renderHandoutPage(index, 120, font, bold);
  const W = Math.round(page.width * 1.12);
  const H = Math.round(page.height * 1.08);
  const canvas = new Raster(W, H, [58, 46, 38]);
  const offX = Math.round((W - page.width) / 2);
  const offY = Math.round((H - page.height) / 2);
  for (let y = 0; y < page.height; y++) {
    for (let x = 0; x < page.width; x++) {
      const s = (y * page.width + x) * 3;
      const d = ((y + offY) * W + x + offX) * 3;
      canvas.data[d] = page.data[s];
      canvas.data[d + 1] = page.data[s + 1];
      canvas.data[d + 2] = page.data[s + 2];
    }
  }
  const photo = scanLook(canvas, angle, seed);
  return jpeg.encode({ data: rasterToRgba(photo), width: photo.width, height: photo.height }, 86).data;
}

function makeSketch(): Uint8Array {
  const size = 900;
  const r = new Raster(size, size, [255, 255, 255]);
  const random = rng(42);
  const cx = size / 2;
  const cy = size / 2 + 20;
  const pts: Point[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? 360 : 140;
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  const wobbly: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    for (let t = 0; t < 1; t += 0.05) wobbly.push([a[0] + (b[0] - a[0]) * t + (random() - 0.5) * 5, a[1] + (b[1] - a[1]) * t + (random() - 0.5) * 5]);
  }
  wobbly.push(wobbly[0]);
  r.fillPolygons(strokePolyline(wobbly, 9), [30, 30, 34]);
  for (let i = 0; i < 70; i++) {
    const a = random() * Math.PI * 2;
    const d = random() * 220;
    r.fillPolygons([circle(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 6 + random() * 5, 12)], [30, 30, 34]);
  }
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = r.data[i * 3];
    rgba[i * 4] = 24;
    rgba[i * 4 + 1] = 24;
    rgba[i * 4 + 2] = 28;
    rgba[i * 4 + 3] = 255 - v;
  }
  return encodePng(rgba, size, size);
}

export async function generateSamples(outDir: string): Promise<string[]> {
  mkdirSync(outDir, { recursive: true });
  const toArrayBuffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const font = opentype.parse(toArrayBuffer(readFileSync(join(here, 'fonts/CourierPrime-Regular.ttf'))));
  const bold = opentype.parse(toArrayBuffer(readFileSync(join(here, 'fonts/CourierPrime-Bold.ttf'))));

  const files: [string, Uint8Array][] = [
    ['lease-14-larkspur-lane.pdf', await makeLease()],
    ['marlow-print-studio-invoices.pdf', await makeInvoices()],
    ['rental-application.pdf', await makeApplication()],
    ['tide-pools-class-handout.pdf', await makeHandout(font, bold)],
    ['tide-pool-notes-1.jpg', makePhoto(3, font, bold, 3.2, 77)],
    ['tide-pool-notes-2.jpg', makePhoto(4, font, bold, -2.4, 78)],
    ['tide-pool-sketch.png', makeSketch()]
  ];
  for (const [name, bytes] of files) writeFileSync(join(outDir, name), bytes);
  return files.map(([name]) => name);
}

// Run directly: `node scripts/samples/generate.ts [outDir]`
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2] ?? join(here, '../../public/samples');
  const started = Date.now();
  const names = await generateSamples(out);
  console.log(`Wrote ${names.length} sample files to ${out} in ${Date.now() - started} ms`);
}
