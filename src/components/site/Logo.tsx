import { cn } from '~/lib/utils';

/**
 * The Foliokit mark: a folio sheet with a folded signal corner and an "F",
 * on an ink tile. Same drawing as public/logo.svg (the icon source).
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox='0 0 64 64' className={cn('size-6', className)} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      <rect width='64' height='64' rx='14' fill='var(--fk-ink, #111110)' />
      <path d='M16 10h22l12 12v32H16z' fill='#fff' />
      <path d='M38 10v12h12z' fill='var(--fk-signal, #ff4a1c)' />
      <path d='M24 22h16v5.5H29.5v4.5H37v5.5h-7.5V46H24z' fill='var(--fk-ink, #111110)' />
    </svg>
  );
}

export function Wordmark({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className='text-[15px] font-semibold tracking-[-0.03em] text-ink'>{name}</span>
    </span>
  );
}
