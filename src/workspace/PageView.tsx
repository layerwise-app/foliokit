import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '~/lib/utils';
import type { SourceFile } from './store';
import { usePageImage } from './thumbs';

/** One page at a readable size, with an overlay layer in page fractions. */
export function PageView({
  file,
  pageIndex,
  maxWidth = 860,
  children,
  className,
  label
}: {
  file: SourceFile;
  pageIndex: number;
  maxWidth?: number;
  children?: ReactNode;
  className?: string;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [visible, setVisible] = useState(false);
  const info = file.pages[pageIndex] ?? { width: 612, height: 792 };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    const io = new IntersectionObserver((e) => setVisible(e.some((x) => x.isIntersecting)), { rootMargin: '400px 0px' });
    io.observe(el);
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  // A quick low-resolution image first, then a sharp one.
  const small = usePageImage(file.id, pageIndex, 320, visible);
  const sharp = usePageImage(file.id, pageIndex, Math.max(320, width * dpr), visible && width > 0);

  return (
    <div className={cn('mx-auto w-full', className)} style={{ maxWidth }}>
      <div
        ref={ref}
        data-page-stage
        className='sheet relative w-full rounded-[2px]'
        style={{ aspectRatio: `${info.width} / ${info.height}` }}
        role='group'
        aria-label={label ?? `Page ${pageIndex + 1}`}
      >
        {sharp || small ? <img src={sharp ?? small!} alt='' draggable={false} className='absolute inset-0 size-full select-none' /> : null}
        {children}
      </div>
    </div>
  );
}
