import {
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFString,
  PDFTextField,
  StandardFonts,
  type PDFDocument,
  type PDFField,
  type PDFFont
} from '@cantoo/pdf-lib';
import { silentContext, type JobContext } from './context';
import { rectToVisualBox, visualFrame } from './geometry';
import { openPdf, savePdf } from './load';

export type FieldType = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'optionlist' | 'other';
export type FieldValue = string | boolean | string[];

export type FieldWidget = {
  pageIndex: number;
  /** Box in visual fractions of the page, origin top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** For radio buttons: the option this widget selects. */
  option?: string;
};

export type FormFieldInfo = {
  name: string;
  label: string;
  type: FieldType;
  value: FieldValue;
  options: string[];
  multiline: boolean;
  maxLength: number | null;
  readOnly: boolean;
  multiSelect: boolean;
  editable: boolean;
  widgets: FieldWidget[];
};

export type FormInfo = {
  fields: FormFieldInfo[];
  /** XFA-only forms can't be filled by pdf-lib. */
  hasXfa: boolean;
};

function humanize(name: string): string {
  const last = name.split('.').pop() ?? name;
  return last
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}

function fieldLabel(field: PDFField): string {
  const tu = field.acroField.dict.lookup(PDFName.of('TU'));
  if (tu instanceof PDFString || tu instanceof PDFHexString) {
    const text = tu.decodeText().trim();
    if (text) return text;
  }
  return humanize(field.getName());
}

function fieldType(field: PDFField): FieldType {
  if (field instanceof PDFTextField) return 'text';
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFDropdown) return 'dropdown';
  if (field instanceof PDFOptionList) return 'optionlist';
  return 'other';
}

function pageIndexByRef(doc: PDFDocument): Map<string, number> {
  return new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
}

/** Finds the page a widget sits on, by /P or by scanning page annotations. */
function widgetPage(doc: PDFDocument, widgetDict: PDFDict, pageRefs: Map<string, number>): number {
  const p = widgetDict.get(PDFName.of('P'));
  if (p instanceof PDFRef && pageRefs.has(p.toString())) return pageRefs.get(p.toString())!;
  const ref = doc.context.getObjectRef(widgetDict);
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const annots = pages[i].node.Annots();
    if (!annots) continue;
    for (let k = 0; k < annots.size(); k++) {
      const a = annots.get(k);
      if ((ref && a instanceof PDFRef && a.toString() === ref.toString()) || annots.lookup(k) === widgetDict) {
        return i;
      }
    }
  }
  return -1;
}

export function describeForm(doc: PDFDocument): FormInfo {
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'));
  const hasXfa = acro instanceof PDFDict && acro.has(PDFName.of('XFA'));
  const form = doc.getForm();
  const pageRefs = pageIndexByRef(doc);
  const pages = doc.getPages();
  const fields: FormFieldInfo[] = [];

  for (const field of form.getFields()) {
    const type = fieldType(field);
    if (type === 'other') continue;
    const widgets: FieldWidget[] = [];
    // With an /Opt array, widgets' on-states are indexes ("0", "1"…) into it.
    const radioOptions = field instanceof PDFRadioGroup ? field.getOptions() : [];
    const allWidgets = field.acroField.getWidgets();
    for (const [w, widget] of allWidgets.entries()) {
      const pageIndex = widgetPage(doc, widget.dict, pageRefs);
      if (pageIndex < 0) continue;
      const box = rectToVisualBox(visualFrame(pages[pageIndex]), widget.getRectangle());
      const entry: FieldWidget = { pageIndex, ...box };
      if (type === 'radio') {
        const on = widget.getOnValue()?.decodeText();
        if (on !== undefined) entry.option = radioOptions.includes(on) ? on : (radioOptions[Number(on)] ?? radioOptions[w] ?? on);
      }
      widgets.push(entry);
    }

    let value: FieldValue = '';
    let options: string[] = [];
    let multiline = false;
    let maxLength: number | null = null;
    let multiSelect = false;
    let editable = false;
    if (field instanceof PDFTextField) {
      value = field.getText() ?? '';
      multiline = field.isMultiline();
      maxLength = field.getMaxLength() ?? null;
    } else if (field instanceof PDFCheckBox) {
      value = field.isChecked();
    } else if (field instanceof PDFRadioGroup) {
      options = field.getOptions();
      value = field.getSelected() ?? '';
    } else if (field instanceof PDFDropdown) {
      options = field.getOptions();
      value = field.getSelected()[0] ?? '';
      editable = field.isEditable();
    } else if (field instanceof PDFOptionList) {
      options = field.getOptions();
      value = field.getSelected();
      multiSelect = field.isMultiselect();
    }

    fields.push({
      name: field.getName(),
      label: fieldLabel(field),
      type,
      value,
      options,
      multiline,
      maxLength,
      readOnly: field.isReadOnly(),
      multiSelect,
      editable,
      widgets
    });
  }

  // Order fields as a reader meets them: by page, then top to bottom.
  fields.sort((a, b) => {
    const wa = a.widgets[0];
    const wb = b.widgets[0];
    if (!wa || !wb) return wa ? -1 : wb ? 1 : 0;
    if (wa.pageIndex !== wb.pageIndex) return wa.pageIndex - wb.pageIndex;
    if (Math.abs(wa.y - wb.y) > 0.01) return wa.y - wb.y;
    return wa.x - wb.x;
  });
  return { fields, hasXfa: hasXfa && fields.length === 0 };
}

export async function readForm(bytes: Uint8Array, password?: string): Promise<FormInfo> {
  const doc = await openPdf(bytes, password);
  return describeForm(doc);
}

export async function fillForm(
  bytes: Uint8Array,
  password: string | undefined,
  values: Record<string, FieldValue>,
  flatten: boolean,
  ctx: JobContext = silentContext
): Promise<Uint8Array> {
  const doc = await openPdf(bytes, password);
  const form = doc.getForm();
  const names = Object.keys(values);
  for (let i = 0; i < names.length; i++) {
    if (i % 20 === 0) {
      ctx.progress((0.6 * i) / names.length, 'Filling fields');
      await ctx.checkpoint();
    }
    const name = names[i];
    const value = values[name];
    let field: PDFField;
    try {
      field = form.getField(name);
    } catch {
      continue;
    }
    if (field.isReadOnly()) continue;
    if (field instanceof PDFTextField) {
      let text = String(value ?? '');
      const max = field.getMaxLength();
      if (max !== undefined) text = text.slice(0, max);
      field.setText(text || undefined);
    } else if (field instanceof PDFCheckBox) {
      if (value === true) field.check();
      else field.uncheck();
    } else if (field instanceof PDFRadioGroup) {
      if (typeof value === 'string' && value && field.getOptions().includes(value)) field.select(value);
      else field.clear();
    } else if (field instanceof PDFDropdown) {
      const v = Array.isArray(value) ? value[0] : String(value ?? '');
      if (v && (field.getOptions().includes(v) || field.isEditable())) field.select(v);
      else field.clear();
    } else if (field instanceof PDFOptionList) {
      const list = (Array.isArray(value) ? value : [String(value ?? '')]).filter((v) => field.getOptions().includes(v));
      if (list.length) field.select(list);
      else field.clear();
    }
  }

  ctx.progress(0.7, flatten ? 'Flattening' : 'Updating fields');
  await ctx.checkpoint();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  fitAutoSizedMultiline(form.getFields(), font);
  form.updateFieldAppearances(font);
  if (flatten) form.flatten({ updateFieldAppearances: false });
  ctx.progress(0.85, 'Writing the PDF');
  return savePdf(doc);
}

/**
 * Multi-line fields with an automatic font size ("0 Tf", common in Acrobat
 * forms) are drawn with one oversized line by pdf-lib, and later lines are
 * lost. Give them a fixed size instead: 11 pt, shrunk until every line
 * (including wrapped ones) fits the box, but never below 6 pt.
 */
export function fitAutoSizedMultiline(fields: PDFField[], font: PDFFont) {
  const tf = /(\/[^\0\t\n\f\r ]+[\0\t\n\f\r ]+)(\d*\.\d+|\d+)([\0\t\n\f\r ]+Tf)/;
  const sizeIn = (da: string | undefined) => {
    const m = da?.match(tf);
    return m ? Number(m[2]) : undefined;
  };
  for (const field of fields) {
    if (!(field instanceof PDFTextField) || !field.isMultiline()) continue;
    const text = field.getText() ?? '';
    const fieldDa = field.acroField.getDefaultAppearance();
    for (const widget of field.acroField.getWidgets()) {
      // pdf-lib reads the widget's /DA first, then the field's.
      const widgetDa = widget.getDefaultAppearance();
      const own = sizeIn(widgetDa);
      const size = own ?? sizeIn(fieldDa);
      if (size !== undefined && size > 0) continue;
      const rect = widget.getRectangle();
      const width = Math.max(1, rect.width - 4);
      const height = Math.max(1, rect.height - 4);
      let fit = 11;
      for (; fit > 6; fit -= 0.5) {
        if (wrapLines(text, font, fit, width) * fit * 1.2 <= height) break;
      }
      // Writes the size where pdf-lib will look for it, keeping font and colour.
      if (own !== undefined) widget.setDefaultAppearance(widgetDa!.replace(tf, `$1${fit}$3`));
      else if (fieldDa && sizeIn(fieldDa) !== undefined) widget.setDefaultAppearance(fieldDa.replace(tf, `$1${fit}$3`));
      else widget.setDefaultAppearance(`${fieldDa ?? '0 g'} /Helv ${fit} Tf`);
    }
  }
}

function wrapLines(text: string, font: PDFFont, size: number, width: number): number {
  let count = 0;
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = '';
    count++;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        count++;
        line = word;
      } else line = next;
    }
  }
  return Math.max(1, count);
}
