import * as React from 'react';
import { cn } from '~/lib/utils';

export function FieldLabel({ children, htmlFor, hint }: { children: React.ReactNode; htmlFor?: string; hint?: React.ReactNode }) {
  return (
    <div className='mb-1.5 flex items-baseline justify-between gap-3'>
      <label htmlFor={htmlFor} className='text-[13px] font-medium text-ink'>
        {children}
      </label>
      {hint ? <span className='num text-[12px] text-ink-soft'>{hint}</span> : null}
    </div>
  );
}

export function Section({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('border-b border-line px-5 py-4 last:border-b-0', className)}>
      {title ? <h3 className='mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-soft'>{title}</h3> : null}
      {children}
    </section>
  );
}

const inputClass =
  'h-9 w-full rounded-[5px] bg-paper px-2.5 text-sm text-ink shadow-[inset_0_0_0_1px_var(--fk-line)] outline-none transition-shadow placeholder:text-ink-soft/80 hover:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--fk-line)_55%,var(--fk-ink))] focus-visible:shadow-[inset_0_0_0_1px_var(--fk-ink)] focus-visible:outline-2 focus-visible:outline-offset-1 aria-[invalid=true]:shadow-[inset_0_0_0_1px_#b3260f] disabled:opacity-50';

export function TextInput({ className, ...props }: React.ComponentProps<'input'>) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export function TextArea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea className={cn(inputClass, 'h-auto min-h-20 resize-y py-2', className)} {...props} />;
}

export function Select({ className, children, ...props }: React.ComponentProps<'select'>) {
  return (
    <div className='relative'>
      <select className={cn(inputClass, 'appearance-none pr-8', className)} {...props}>
        {children}
      </select>
      <svg aria-hidden viewBox='0 0 12 12' className='pointer-events-none absolute top-1/2 right-2.5 size-3 -translate-y-1/2 text-ink-soft'>
        <path d='M3 4.5 6 7.5 9 4.5' fill='none' stroke='currentColor' strokeWidth='1.5' />
      </svg>
    </div>
  );
}

export function Checkbox({ label, className, ...props }: Omit<React.ComponentProps<'input'>, 'type'> & { label: React.ReactNode }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 text-sm text-ink', props.disabled && 'cursor-not-allowed opacity-50', className)}>
      <input
        type='checkbox'
        className='mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded-[3px] bg-paper shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--fk-line)_50%,var(--fk-ink))] checked:bg-ink checked:bg-[url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2016%2016%27%3E%3Cpath%20d=%27M3.5%208.5l3%203%206-7%27%20fill=%27none%27%20stroke=%27white%27%20stroke-width=%272%27/%3E%3C/svg%3E")] checked:shadow-none'
        {...props}
      />
      <span className='leading-5'>{label}</span>
    </label>
  );
}

export function Slider({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type='range'
      className={cn(
        'h-5 w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-ink [&::-moz-range-track]:h-[3px] [&::-moz-range-track]:rounded [&::-moz-range-track]:bg-line [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded [&::-webkit-slider-runnable-track]:bg-line [&::-webkit-slider-thumb]:-mt-[5.5px] [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink',
        className
      )}
      {...props}
    />
  );
}

type Option<T extends string> = { value: T; label: React.ReactNode; title?: string };

/** A radio group drawn as a segmented control; arrow keys move the choice. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
  size = 'md'
}: {
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
  label: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const index = options.findIndex((o) => o.value === value);
  const move = (delta: number) => {
    const next = (index + delta + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div
      role='radiogroup'
      aria-label={label}
      className={cn('flex rounded-[6px] bg-ink/[0.06] p-0.5', className)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          move(1);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          move(-1);
        }
      }}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type='button'
            role='radio'
            aria-checked={active}
            title={o.title}
            tabIndex={active || (index < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[4px] px-2 font-medium whitespace-nowrap transition-[background-color,box-shadow,color] duration-100',
              size === 'sm' ? 'h-6 text-[12px]' : 'h-8 text-[13px]',
              active ? 'bg-paper text-ink shadow-[0_0_0_1px_rgb(17_17_16/0.08),0_1px_2px_rgb(17_17_16/0.12)]' : 'text-ink-soft hover:text-ink'
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
