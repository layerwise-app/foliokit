import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { config } from '~/foliokit.config';
import { cn } from '~/lib/utils';
import { useTouchLayout } from './touch';
import { targetIds, useWorkspaceState, type PageItem, type SourceFile, type Workspace } from './store';
import { usePageImage } from './thumbs';

export type GridCapabilities = {
  reorder?: boolean;
  rotate?: boolean;
  remove?: boolean;
  select?: boolean;
};

export type GridProps = {
  ws: Workspace;
  capabilities: GridCapabilities;
  /** Thumbnail size in CSS pixels (cell width). */
  size?: number;
  /** Drawn on top of the page, inside the sheet. */
  overlay?: (page: PageItem, position: number) => ReactNode;
  /** Drawn above the page cell, e.g. "File 2 starts here". */
  marker?: (page: PageItem, position: number) => ReactNode;
  dimmed?: (page: PageItem, position: number) => boolean;
  /** Replaces the page image, e.g. a laid-out photo for Images to PDF. */
  renderSheet?: (page: PageItem, file: SourceFile | undefined) => ReactNode;
  /** The sheet's aspect, if it differs from the page (width / height). */
  aspect?: (page: PageItem, file: SourceFile | undefined) => number;
  label?: string;
  /** Turn the whole sheet with the page's rotation (off when the tool turns content instead). */
  rotateSheet?: boolean;
};

function pageSize(page: PageItem, file: SourceFile | undefined) {
  if (page.blank) return page.blank;
  const info = file?.pages[page.index];
  return info ? { width: info.width, height: info.height } : { width: 612, height: 792 };
}

export function PageGrid({ ws, capabilities, size = 168, overlay, marker, dimmed, renderSheet, aspect, label = 'Pages', rotateSheet = true }: GridProps) {
  const pages = useWorkspaceState(ws, (s) => s.pages);
  const files = useWorkspaceState(ws, (s) => s.files);
  const selected = useWorkspaceState(ws, (s) => s.selected);
  const focused = useWorkspaceState(ws, (s) => s.focused);
  const [activeId, setActiveId] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const fileMap = new Map(files.map((f) => [f.id, f]));
  const multiFile = files.length > 1;
  const reorder = !!capabilities.reorder;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } })
  );

  const columns = useCallback(() => {
    const cards = gridRef.current?.querySelectorAll<HTMLElement>('[data-page-card]');
    if (!cards?.length) return 1;
    const top = cards[0].offsetTop;
    let n = 0;
    for (const c of cards) {
      if (c.offsetTop !== top) break;
      n++;
    }
    return Math.max(1, n);
  }, []);

  // Keep DOM focus on the focused card when it changes by keyboard.
  const keyboardMove = useRef(false);
  useLayoutEffect(() => {
    if (!keyboardMove.current || !focused) return;
    keyboardMove.current = false;
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-page-card="${focused}"]`);
    el?.focus({ preventScroll: false });
    el?.scrollIntoView({ block: 'nearest' });
  }, [focused, pages]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const state = ws.getState();
    if (!state.pages.length) return;
    const index = Math.max(0, state.pages.findIndex((p) => p.id === state.focused));
    const mod = e.metaKey || e.ctrlKey;
    const cols = columns();
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
    if (e.key in step) {
      e.preventDefault();
      if (mod && reorder) {
        keyboardMove.current = true;
        ws.nudgePages(targetIds(state), step[e.key]);
        return;
      }
      const next = Math.max(0, Math.min(state.pages.length - 1, index + step[e.key]));
      keyboardMove.current = true;
      if (e.shiftKey && capabilities.select) ws.select(state.pages[next].id, 'range');
      else ws.focus(state.pages[next].id);
      return;
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      keyboardMove.current = true;
      ws.focus(state.pages[e.key === 'Home' ? 0 : state.pages.length - 1].id);
      return;
    }
    if ((e.key === ' ' || e.key === 'Enter') && capabilities.select && state.focused) {
      e.preventDefault();
      ws.select(state.focused, mod || e.key === ' ' ? 'toggle' : 'single');
    }
  };

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setActiveId(id);
    const state = ws.getState();
    if (!state.selected.includes(id)) ws.select(id, 'single');
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const state = ws.getState();
    const moving = state.selected.includes(String(active.id)) ? targetIds(state) : [String(active.id)];
    if (moving.includes(String(over.id))) return;
    const from = state.pages.findIndex((p) => p.id === active.id);
    const to = state.pages.findIndex((p) => p.id === over.id);
    const rest = state.pages.filter((p) => !moving.includes(p.id));
    const overInRest = rest.findIndex((p) => p.id === over.id);
    ws.movePages(moving, overInRest + (from < to ? 1 : 0));
  };

  const activePage = activeId ? pages.find((p) => p.id === activeId) : null;
  const dragCount = activeId && selected.includes(activeId) ? selected.length : 1;
  const tabStop = focused && pages.some((p) => p.id === focused) ? focused : pages[0]?.id;

  const grid = (
    <div
      ref={gridRef}
      role='listbox'
      aria-label={label}
      aria-multiselectable={capabilities.select ? true : undefined}
      onKeyDown={onKeyDown}
      className='grid gap-x-4 gap-y-5 sm:gap-x-6 sm:gap-y-7'
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${size}px, calc(50% - 12px)), 1fr))` }}
    >
      {pages.map((page, i) => (
        <SortablePage
          key={page.id}
          page={page}
          position={i}
          file={fileMap.get(page.fileId)}
          ws={ws}
          selected={selected.includes(page.id)}
          focused={focused === page.id}
          tabStop={tabStop === page.id}
          ghost={activeId !== null && activeId !== page.id && dragCount > 1 && selected.includes(page.id)}
          capabilities={capabilities}
          multiFile={multiFile}
          size={size}
          overlay={overlay}
          marker={marker}
          dimmed={dimmed?.(page, i) ?? false}
          renderSheet={renderSheet}
          aspect={aspect}
          rotateSheet={rotateSheet}
        />
      ))}
    </div>
  );

  if (!reorder) return grid;
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
      accessibility={{
        screenReaderInstructions: { draggable: 'Use arrow keys to move focus, and Command or Control with arrows to move pages.' }
      }}
    >
      <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
        {grid}
      </SortableContext>
      <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {activePage ? (
          <div className='relative'>
            <Sheet page={activePage} file={fileMap.get(activePage.fileId)} size={size} lifted multiFile={multiFile} renderSheet={renderSheet} aspect={aspect} />
            {dragCount > 1 ? (
              <span className='num absolute -top-2 -right-2 grid h-6 min-w-6 place-items-center rounded-full bg-ink px-1.5 text-[12px] text-paper'>
                {dragCount}
              </span>
            ) : null}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

type CardProps = {
  page: PageItem;
  position: number;
  file: SourceFile | undefined;
  ws: Workspace;
  selected: boolean;
  focused: boolean;
  tabStop: boolean;
  ghost: boolean;
  capabilities: GridCapabilities;
  multiFile: boolean;
  size: number;
  overlay?: GridProps['overlay'];
  marker?: GridProps['marker'];
  dimmed: boolean;
  renderSheet?: GridProps['renderSheet'];
  aspect?: GridProps['aspect'];
  rotateSheet: boolean;
};

const SortablePage = memo(function SortablePage(props: CardProps) {
  const { page, capabilities } = props;
  const sortable = useSortable({ id: page.id, disabled: !capabilities.reorder });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(sortable.transform),
    transition: sortable.transition
  };
  return (
    <PageCard
      {...props}
      dragging={sortable.isDragging}
      setNodeRef={sortable.setNodeRef}
      dragHandle={capabilities.reorder ? { ...sortable.attributes, ...sortable.listeners } : undefined}
      style={style}
    />
  );
});

function PageCard({
  page,
  position,
  file,
  ws,
  selected,
  focused,
  tabStop,
  ghost,
  capabilities,
  multiFile,
  size,
  overlay,
  marker,
  dimmed,
  renderSheet,
  aspect,
  rotateSheet,
  dragging,
  setNodeRef,
  dragHandle,
  style
}: CardProps & {
  dragging: boolean;
  setNodeRef: (el: HTMLElement | null) => void;
  dragHandle?: Record<string, unknown>;
  style: CSSProperties;
}) {
  const rotation = ((page.rotation % 360) + 360) % 360;
  const select = capabilities.select;
  const touch = useTouchLayout();
  const totalPages = useWorkspaceState(ws, (s) => s.pages.length);
  // dnd-kit's own role/tabIndex attributes are replaced by the listbox semantics.
  const { role: _r, tabIndex: _t, 'aria-roledescription': _d, 'aria-describedby': _db, 'aria-pressed': _p, ...handle } = (dragHandle ?? {}) as Record<string, unknown>;
  void _r;
  void _t;
  void _d;
  void _db;
  void _p;
  return (
    <div
      ref={setNodeRef}
      style={style}
      data-page-card={page.id}
      role='option'
      aria-selected={select ? selected : undefined}
      aria-label={`Page ${position + 1}${page.blank ? ', blank' : ''}${multiFile && file ? `, from ${file.name}` : ''}${rotation ? `, turned ${rotation}°` : ''}`}
      tabIndex={tabStop ? 0 : -1}
      onFocus={() => {
        if (!focused) ws.focus(page.id);
      }}
      onClick={(e) => {
        if (!select) {
          ws.focus(page.id);
          return;
        }
        ws.select(page.id, e.shiftKey ? 'range' : e.metaKey || e.ctrlKey || touch ? 'toggle' : 'single');
      }}
      className={cn(
        'group relative rounded-[6px] outline-offset-4 select-none',
        dragging && 'z-10 opacity-0',
        ghost && 'opacity-35',
        capabilities.reorder && 'cursor-grab active:cursor-grabbing'
      )}
      {...handle}
    >
      {marker ? <div className='pointer-events-none absolute -top-4 left-0 z-10'>{marker(page, position)}</div> : null}
      <div className={cn('transition-opacity duration-150', dimmed && 'opacity-35')}>
        <Sheet
          page={page}
          file={file}
          size={size}
          selected={selected}
          multiFile={multiFile}
          overlay={overlay ? overlay(page, position) : null}
          renderSheet={renderSheet}
          aspect={aspect}
          rotation={rotateSheet ? page.rotation : 0}
        />
      </div>
      <div className='mt-2 flex h-4 items-center gap-1.5 px-0.5 text-[11px] leading-none text-ink-soft'>
        <span className={cn('num', selected && 'font-semibold text-ink')}>{position + 1}</span>
        {rotation ? <span className='num'>· {rotation}°</span> : null}
        {page.blank ? <span>· blank</span> : null}
        {multiFile && file ? <span className='ml-auto min-w-0 truncate'>{shortName(file.name)}</span> : null}
      </div>
      {(capabilities.rotate || capabilities.remove) && touch ? (
        // Touch: always-visible buttons under the page, big enough to tap.
        <div className='mt-1.5 flex gap-1' onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {capabilities.rotate ? (
            <TouchAction label={`Turn page ${position + 1} left`} onClick={() => ws.rotatePages([page.id], -90)}>
              <path d='M5.5 4.5H3V2M3.3 4.4A5 5 0 1 1 3 9' />
            </TouchAction>
          ) : null}
          {capabilities.rotate ? (
            <TouchAction label={`Turn page ${position + 1} right`} onClick={() => ws.rotatePages([page.id], 90)}>
              <path d='M10.5 4.5H13V2M12.7 4.4A5 5 0 1 0 13 9' />
            </TouchAction>
          ) : null}
          {capabilities.remove ? (
            <TouchAction label={`Remove page ${position + 1}`} onClick={() => ws.deletePages([page.id])} disabled={totalPages <= 1}>
              <path d='M4 4l8 8M12 4l-8 8' />
            </TouchAction>
          ) : null}
        </div>
      ) : null}
      {(capabilities.rotate || capabilities.remove) && !touch ? (
        <div
          aria-hidden
          className='absolute top-1.5 right-1.5 flex gap-0.5 rounded-[5px] bg-ink/85 p-0.5 opacity-0 transition-opacity duration-100 group-focus-within:opacity-100 group-hover:opacity-100'
        >
          {capabilities.rotate ? (
            <CardAction label='Turn left' onClick={() => ws.rotatePages([page.id], -90)}>
              <path d='M5.5 4.5H3V2M3.3 4.4A5 5 0 1 1 3 9' />
            </CardAction>
          ) : null}
          {capabilities.rotate ? (
            <CardAction label='Turn right' onClick={() => ws.rotatePages([page.id], 90)}>
              <path d='M10.5 4.5H13V2M12.7 4.4A5 5 0 1 0 13 9' />
            </CardAction>
          ) : null}
          {capabilities.remove ? (
            <CardAction label='Remove page' onClick={() => ws.deletePages([page.id])}>
              <path d='M4 4l8 8M12 4l-8 8' />
            </CardAction>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TouchAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type='button'
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className='grid h-9 flex-1 place-items-center rounded-[5px] bg-paper text-ink shadow-[inset_0_0_0_1px_var(--fk-line)] active:bg-ink/[0.06] disabled:text-ink/30'
    >
      <svg viewBox='0 0 16 16' className='size-4' fill='none' stroke='currentColor' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round' aria-hidden>
        {children}
      </svg>
    </button>
  );
}

function CardAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type='button'
      tabIndex={-1}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className='grid size-6 place-items-center rounded-[3px] text-paper hover:bg-white/15'
    >
      <svg viewBox='0 0 16 16' className='size-3.5' fill='none' stroke='currentColor' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round'>
        {children}
      </svg>
    </button>
  );
}

function shortName(name: string) {
  return name.replace(/\.pdf$/i, '');
}

/** The white sheet with its page image, sized to fit a square cell. */
export function Sheet({
  page,
  file,
  size,
  selected,
  lifted,
  multiFile,
  overlay,
  renderSheet,
  aspect,
  rotation = 0
}: {
  page: PageItem;
  file: SourceFile | undefined;
  size: number;
  selected?: boolean;
  lifted?: boolean;
  multiFile?: boolean;
  overlay?: ReactNode;
  renderSheet?: GridProps['renderSheet'];
  aspect?: GridProps['aspect'];
  rotation?: number;
}) {
  const { width, height } = pageSize(page, file);
  const ratio = aspect ? aspect(page, file) : width / height;
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [cell, setCell] = useState(size);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => setVisible(entries.some((e) => e.isIntersecting)), { rootMargin: '600px 0px' });
    io.observe(el);
    const ro = new ResizeObserver(() => setCell(el.clientWidth || size));
    ro.observe(el);
    return () => {
      io.disconnect();
      ro.disconnect();
    };
  }, [size]);

  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const sheetW = ratio >= 1 ? 0.92 : 0.92 * ratio;
  const sheetH = ratio >= 1 ? 0.92 / ratio : 0.92;
  const image = usePageImage(page.blank || renderSheet || file?.kind !== 'pdf' ? null : file.id, page.index, cell * sheetW * dpr, visible);
  const quarter = (((Math.round(rotation / 90) % 4) + 4) % 4) % 2 === 1;
  const shownW = quarter ? sheetH : sheetW;
  const shownH = quarter ? sheetW : sheetH;
  const edge = multiFile && file ? config.colors.fileEdges[file.colorIndex % config.colors.fileEdges.length] : null;

  return (
    <div ref={ref} className='relative aspect-square w-full'>
      <div
        className={cn(
          'turn absolute inset-0 m-auto overflow-hidden rounded-[2px] bg-paper',
          lifted ? 'shadow-lifted' : 'shadow-sheet',
          selected && 'ring-2 ring-ink ring-offset-2 ring-offset-canvas'
        )}
        style={{ width: `${sheetW * 100}%`, height: `${sheetH * 100}%`, transform: `rotate(${rotation}deg)` }}
      >
        {renderSheet ? (
          renderSheet(page, file)
        ) : image ? (
          <img src={image} alt='' draggable={false} className='absolute inset-0 size-full object-fill' />
        ) : null}
        {overlay ? <div className='pointer-events-none absolute inset-0'>{overlay}</div> : null}
        {edge ? <span aria-hidden className='absolute inset-y-0 left-0 w-[3px]' style={{ background: edge }} /> : null}
      </div>
      {selected ? (
        <span
          aria-hidden
          className='absolute grid size-5 place-items-center rounded-full bg-ink text-paper shadow-sm'
          style={{ top: `calc(${((1 - shownH) / 2) * 100}% - 7px)`, left: `calc(${((1 - shownW) / 2) * 100}% - 7px)` }}
        >
          <svg viewBox='0 0 16 16' className='size-3' fill='none' stroke='currentColor' strokeWidth='2.2'>
            <path d='M3.5 8.5l3 3 6-7' />
          </svg>
        </span>
      ) : null}
    </div>
  );
}
