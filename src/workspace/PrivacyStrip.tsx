import { Popover } from 'radix-ui';
import { useSyncExternalStore } from 'react';
import { getNetworkState, getServerNetworkState, subscribeNetwork } from '~/engine/network';
import { cn } from '~/lib/utils';

/**
 * Says files stay on this device, with a live count of network requests
 * since a file was opened (from the Resource Timing API).
 */
export function PrivacyStrip({ className }: { className?: string }) {
  const net = useSyncExternalStore(subscribeNetwork, getNetworkState, getServerNetworkState);
  const open = net.openedAt !== null;
  const clean = net.count === 0;
  return (
    <div
      className={cn(
        'flex h-8 shrink-0 items-center gap-3 bg-ink px-3 text-[12px] text-paper/80 sm:px-4',
        className
      )}
    >
      <span className='flex items-center gap-2'>
        <span aria-hidden className={cn('size-1.5 rounded-full', clean ? 'bg-[#4ade80]' : 'bg-signal')} />
        <span className='text-paper'>Files stay on this device</span>
      </span>
      <span aria-hidden className='h-3 w-px bg-paper/20' />
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type='button'
            className='flex min-w-0 items-center gap-1.5 rounded-[3px] px-1 py-0.5 hover:bg-white/10 focus-visible:outline-paper'
            aria-label={`${net.count} network requests since you opened a file`}
          >
            <span className='truncate max-sm:hidden'>{open ? 'Network requests since you opened a file' : 'Network requests after you open a file'}</span>
            <span className='truncate sm:hidden'>Requests since open</span>
            <span data-testid='network-count' className={cn('num rounded-[3px] px-1.5 py-px text-[12px]', clean ? 'bg-white/10 text-paper' : 'bg-signal text-ink')}>
              {open ? net.count : '—'}
            </span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side='top' align='start' sideOffset={8} className='z-50 w-[min(92vw,380px)] rounded-[8px] bg-paper p-4 text-[13px] leading-5 text-ink shadow-panel'>
            <p className='font-semibold'>How this is measured</p>
            <p className='mt-1 text-ink-soft'>
              Your browser’s Resource Timing log records every request this page and its workers make. Everything Foliokit needs is loaded before you
              open a file, so the count stays at zero while you work.
            </p>
            {net.requests.length ? (
              <ul className='num mt-3 max-h-40 space-y-1 overflow-auto text-[11px]'>
                {net.requests.map((r, i) => (
                  <li key={`${r.url}-${i}`} className='truncate'>
                    {r.initiator} · {r.url}
                  </li>
                ))}
              </ul>
            ) : (
              <p className='num mt-3 text-[12px]'>{open ? 'No requests since the file was opened.' : 'No file is open yet.'}</p>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <span className='ml-auto hidden text-paper/55 lg:inline'>pdf.js and pdf-lib, running in your browser</span>
    </div>
  );
}
