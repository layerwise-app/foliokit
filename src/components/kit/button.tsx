import * as React from 'react';
import { cn } from '~/lib/utils';

type Variant = 'primary' | 'ink' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const variants: Record<Variant, string> = {
  primary:
    'bg-signal text-ink hover:bg-[color-mix(in_oklab,var(--fk-signal)_88%,black)] active:bg-[color-mix(in_oklab,var(--fk-signal)_80%,black)] disabled:bg-[color-mix(in_oklab,var(--fk-signal)_35%,var(--fk-canvas))] disabled:text-ink/60',
  ink: 'bg-ink text-paper hover:bg-[color-mix(in_oklab,var(--fk-ink)_86%,white)] disabled:bg-ink/40',
  outline:
    'bg-paper text-ink shadow-[inset_0_0_0_1px_var(--fk-line)] hover:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--fk-line)_55%,var(--fk-ink))] disabled:text-ink/45',
  ghost: 'text-ink hover:bg-ink/[0.06] disabled:text-ink/40',
  danger: 'text-[#b3260f] hover:bg-[#b3260f]/[0.08] disabled:text-ink/40'
};

const sizes: Record<Size, string> = {
  sm: 'h-7 gap-1.5 px-2.5 text-[13px]',
  md: 'h-9 gap-2 px-3.5 text-sm',
  lg: 'h-11 gap-2 px-5 text-[15px]',
  icon: 'size-9 justify-center',
  'icon-sm': 'size-7 justify-center'
};

export type ButtonProps = React.ComponentProps<'button'> & {
  variant?: Variant;
  size?: Size;
};

export function Button({ variant = 'outline', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-[5px] font-medium tracking-[-0.01em] transition-[background-color,box-shadow,color] duration-100 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
}

/** Keyboard shortcut chips, e.g. <Keys keys={['⌘', 'S']} />. */
export function Keys({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} aria-hidden>
      {keys.map((k) => (
        <kbd key={k} className='kbd'>
          {k}
        </kbd>
      ))}
    </span>
  );
}
