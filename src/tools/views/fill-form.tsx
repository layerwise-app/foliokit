import { Link } from '@tanstack/react-router';
import { Fragment, useEffect, useState } from 'react';
import { Checkbox, FieldLabel, Section, Select, TextArea, TextInput } from '~/components/kit/fields';
import { isToolEnabled } from '~/foliokit.config';
import { jobWorker } from '~/engine/client';
import type { OutputFile } from '~/engine/pdf/context';
import type { FieldValue, FormFieldInfo, FormInfo } from '~/engine/pdf/forms';
import { AUTO_SIZE_MIN, fitMultiline, type Fit } from '~/engine/pdf/text-fit';
import { usePersistentState } from '~/lib/device-store';
import { cn } from '~/lib/utils';
import { PageView } from '~/workspace/PageView';
import { useWorkspaceState } from '~/workspace/store';
import type { ToolHook } from '~/workspace/ToolWorkspace';
import { Hint, InspectorIntro, readyFiles, sourceOf } from './shared';

const domId = (i: number) => `form-field-${i}`;

// Helvetica widths, as the PDF uses (Arial has the same metrics).
let measureCtx: CanvasRenderingContext2D | null = null;
function helvetica(text: string, size: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.5;
  measureCtx.font = `${size}px Helvetica, Arial, sans-serif`;
  return measureCtx.measureText(text).width;
}

/** How a multi-line text field's value fits each of its boxes, in page points. */
function fitField(field: FormFieldInfo, value: FieldValue, pages: { width: number; height: number }[]): Fit | null {
  if (field.type !== 'text' || !field.multiline || typeof document === 'undefined') return null;
  const text = String(value ?? '');
  let worst: Fit | null = null;
  for (const w of field.widgets) {
    const page = pages[w.pageIndex];
    if (!page) continue;
    const fit = fitMultiline(text, { width: w.width * page.width, height: w.height * page.height }, helvetica, field.fontSize ?? 0);
    if (!worst || (!fit.fits && worst.fits)) worst = fit;
  }
  return worst;
}

function FieldInput({ field, index, value, onChange, onFocus }: { field: FormFieldInfo; index: number; value: FieldValue; onChange: (v: FieldValue) => void; onFocus: () => void }) {
  const id = domId(index);
  const common = { id, onFocus, disabled: field.readOnly };
  switch (field.type) {
    case 'text':
      return field.multiline ? (
        <TextArea {...common} value={String(value ?? '')} maxLength={field.maxLength ?? undefined} onChange={(e) => onChange(e.target.value)} rows={3} />
      ) : (
        <TextInput {...common} value={String(value ?? '')} maxLength={field.maxLength ?? undefined} onChange={(e) => onChange(e.target.value)} />
      );
    case 'checkbox':
      return <Checkbox {...common} label={field.label} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
    case 'radio':
      return (
        <div role='radiogroup' aria-labelledby={`${id}-label`} className='flex flex-wrap gap-x-4 gap-y-2'>
          {field.options.map((opt, k) => (
            <label key={opt} className='flex cursor-pointer items-center gap-2 text-sm'>
              <input
                id={k === 0 ? id : undefined}
                type='radio'
                name={id}
                checked={value === opt}
                disabled={field.readOnly}
                onFocus={onFocus}
                onChange={() => onChange(opt)}
                className='size-4 cursor-pointer accent-[var(--fk-ink)]'
              />
              {opt}
            </label>
          ))}
        </div>
      );
    case 'dropdown':
      return field.editable ? (
        <>
          <TextInput {...common} list={`${id}-list`} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
          <datalist id={`${id}-list`}>
            {field.options.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </>
      ) : (
        <Select {...common} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          <option value=''>—</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      );
    case 'optionlist': {
      const list = Array.isArray(value) ? value : [];
      return (
        <div className='space-y-1.5'>
          {field.options.map((o, k) => (
            <Checkbox
              key={o}
              id={k === 0 ? id : undefined}
              label={o}
              onFocus={onFocus}
              checked={list.includes(o)}
              onChange={(e) =>
                onChange(field.multiSelect ? (e.target.checked ? [...list, o] : list.filter((x) => x !== o)) : e.target.checked ? [o] : [])
              }
            />
          ))}
        </div>
      );
    }
    default:
      return null;
  }
}

function displayValue(field: FormFieldInfo, value: FieldValue, option?: string): string {
  if (field.type === 'checkbox') return value === true ? '✓' : '';
  if (field.type === 'radio') return value === option ? '●' : '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value ?? '');
}

export const useFillForm: ToolHook = ({ ws }) => {
  const files = useWorkspaceState(ws, (s) => s.files);
  const file = files.find((f) => f.status === 'ready');
  const [form, setForm] = useState<{ fileId: string; info?: FormInfo; error?: string } | null>(null);
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [active, setActive] = useState<string | null>(null);
  const [o, setO] = usePersistentState('fill-form', { flatten: false });

  useEffect(() => {
    if (!file) {
      setForm(null);
      return;
    }
    const abort = new AbortController();
    setForm({ fileId: file.id });
    jobWorker()
      .call<FormInfo>('form-read', { source: sourceOf(file) }, { signal: abort.signal })
      .then((info) => {
        setForm({ fileId: file.id, info });
        setValues(Object.fromEntries(info.fields.map((f) => [f.name, f.value])));
        setActive(null);
      })
      .catch((e: Error) => !abort.signal.aborted && setForm({ fileId: file.id, error: e.message }));
    return () => abort.abort();
  }, [file?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const info = form?.fileId === file?.id ? form?.info : undefined;
  const fields = info?.fields ?? [];
  const filled = fields.filter((f) => {
    const v = values[f.name];
    return Array.isArray(v) ? v.length > 0 : v !== '' && v !== false && v != null;
  }).length;

  const focusField = (name: string) => {
    const i = fields.findIndex((f) => f.name === name);
    setActive(name);
    document.getElementById(domId(i))?.focus({ preventScroll: false });
  };
  const showOnPage = (name: string) => {
    setActive(name);
    document.querySelector(`[data-field-box="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const byPage = new Map<number, FormFieldInfo[]>();
  for (const f of fields) {
    const p = f.widgets[0]?.pageIndex ?? 0;
    byPage.set(p, [...(byPage.get(p) ?? []), f]);
  }

  return {
    capabilities: {},
    canvas: file ? (
      <div className='space-y-8'>
        {file.pages.map((pageInfo, pageIndex) => (
          // A size container, so cqw below is a share of the page width.
          <PageView key={pageIndex} file={file} pageIndex={pageIndex} maxWidth={820} label={`Form page ${pageIndex + 1}`} className='@container'>
            {fields.flatMap((f) =>
              f.widgets
                .filter((w) => w.pageIndex === pageIndex)
                .map((w, k) => {
                  const shown = displayValue(f, values[f.name], w.option);
                  const isActive = active === f.name;
                  const tick = f.type === 'checkbox' || f.type === 'radio';
                  const multiline = f.type === 'text' && f.multiline;
                  // Text size in page points, as in the saved PDF: up to 11 pt
                  // for multi-line fields, shrunk so every line fits.
                  const boxPt = w.height * pageInfo.height;
                  const pt = tick
                    ? boxPt * 0.7
                    : multiline
                      ? fitMultiline(shown, { width: w.width * pageInfo.width, height: boxPt }, helvetica, f.fontSize ?? 0).size
                      : Math.min(boxPt * 0.7, 12);
                  return (
                    <button
                      key={`${f.name}-${k}`}
                      type='button'
                      tabIndex={-1}
                      // A mouse shortcut to the field in the side panel, which is the accessible path.
                      aria-hidden
                      data-field-box={f.name}
                      title={`${f.label}${w.option ? `: ${w.option}` : ''}`}
                      onClick={() => {
                        if (f.type === 'radio' && w.option) setValues((v) => ({ ...v, [f.name]: w.option! }));
                        if (f.type === 'checkbox') setValues((v) => ({ ...v, [f.name]: v[f.name] !== true }));
                        focusField(f.name);
                      }}
                      className={cn(
                        'absolute flex overflow-hidden rounded-[2px] text-left transition-[background-color,box-shadow] duration-100',
                        tick ? 'items-center justify-center' : multiline ? 'items-start px-[0.4%] py-[0.3%]' : 'items-center px-[0.4%]',
                        isActive
                          ? 'bg-signal/15 shadow-[0_0_0_2px_var(--fk-signal)]'
                          : 'bg-[#2d55d8]/[0.07] shadow-[0_0_0_1px_rgb(45_85_216/0.35)] hover:bg-[#2d55d8]/[0.12]'
                      )}
                      style={{ left: `${w.x * 100}%`, top: `${w.y * 100}%`, width: `${w.width * 100}%`, height: `${w.height * 100}%` }}
                    >
                      <span
                        className={cn(
                          'w-full text-ink',
                          tick ? 'text-center leading-none' : multiline ? 'leading-[1.2] break-words whitespace-pre-line' : 'truncate leading-tight'
                        )}
                        style={{ fontSize: `max(6px, ${((pt / pageInfo.width) * 100).toFixed(3)}cqw)`, fontFamily: 'Helvetica, Arial, sans-serif' }}
                      >
                        {shown}
                      </span>
                    </button>
                  );
                })
            )}
          </PageView>
        ))}
      </div>
    ) : null,
    inspector: (
      <>
        <InspectorIntro title='Fill form'>
          {info ? `${fields.length} ${fields.length === 1 ? 'field' : 'fields'} found · ${filled} filled.` : 'Reading the form…'} Focus a field to see it on the page.
        </InspectorIntro>
        {form?.error ? (
          <Section>
            <p className='text-[13px] text-[#8f1d0b]'>{form.error}</p>
          </Section>
        ) : null}
        {info && fields.length === 0 ? (
          <Section>
            <p className='text-[14px] font-medium'>No form fields in this PDF.</p>
            <p className='mt-1 text-[13px] leading-5 text-ink-soft'>
              {info.hasXfa
                ? 'This form was made with XFA, an older format that only Adobe software can fill.'
                : 'It may be a scanned or printed form.'}{' '}
              {isToolEnabled('sign-pdf') ? (
                <>
                  You can still add your name and the date with{' '}
                  <Link to='/sign-pdf' className='underline underline-offset-2'>
                    Sign PDF
                  </Link>
                  .
                </>
              ) : null}
            </p>
          </Section>
        ) : null}
        {[...byPage.entries()].map(([pageIndex, list]) => (
          <Section key={pageIndex} title={file && file.pages.length > 1 ? `Page ${pageIndex + 1}` : 'Fields'}>
            <div className='space-y-1'>
              {list.map((f) => {
                const i = fields.indexOf(f);
                return (
                  <Fragment key={f.name}>
                    <div className={cn('-mx-2 rounded-[6px] px-2 py-2 transition-colors', active === f.name && 'bg-signal/[0.08]')}>
                      {f.type !== 'checkbox' ? (
                        <FieldLabel htmlFor={domId(i)}>
                          <span id={`${domId(i)}-label`}>{f.label}</span>
                        </FieldLabel>
                      ) : null}
                      <FieldInput field={f} index={i} value={values[f.name]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} onFocus={() => showOnPage(f.name)} />
                      {f.readOnly ? <p className='mt-1 text-[11px] text-ink-soft'>Read-only in this PDF.</p> : null}
                      {(() => {
                        const fit = file ? fitField(f, values[f.name], file.pages) : null;
                        if (!fit || fit.fits) return null;
                        return (
                          <p id={`${domId(i)}-fit`} role='status' className='mt-1.5 text-[12px] leading-4 text-[#8f1d0b]'>
                            Too long for its box: {fit.visibleLines} of {fit.lines} lines fit
                            {f.fontSize ? ` at ${fit.size} pt` : `, even at ${AUTO_SIZE_MIN} pt`}. Shorten it, or the rest is cut off in the PDF.
                          </p>
                        );
                      })()}
                    </div>
                  </Fragment>
                );
              })}
            </div>
          </Section>
        ))}
        {fields.length ? (
          <Section title='When saving'>
            <Checkbox label='Flatten the form' checked={o.flatten} onChange={(e) => setO({ flatten: e.target.checked })} />
            <div className='mt-1.5 pl-[26px]'>
              <Hint>Turns answers into page content, so they can’t be changed and look the same everywhere.</Hint>
            </div>
          </Section>
        ) : null}
      </>
    ),
    action: {
      label: 'Download filled PDF',
      busyLabel: 'Filling',
      disabledReason: !info ? (form?.error ? 'This form couldn’t be read.' : 'Reading the form…') : fields.length === 0 ? 'This PDF has no fields to fill.' : undefined,
      run: async ({ signal, onProgress }) => {
        const f = readyFiles(ws.getState())[0];
        const r = await jobWorker().call<{ files: OutputFile[] }>('form-fill', { source: sourceOf(f), values, flatten: o.flatten }, { signal, onProgress });
        return { files: r.files, facts: [`${filled} of ${fields.length} fields filled`, o.flatten ? 'flattened' : 'still editable'] };
      }
    }
  };
};
