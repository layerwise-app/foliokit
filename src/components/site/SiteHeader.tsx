import { Link, useRouterState } from '@tanstack/react-router';
import { DropdownMenu, Popover } from 'radix-ui';
import { useRef, useState } from 'react';
import { config, enabledTools } from '~/foliokit.config';
import { Button } from '~/components/kit/button';
import { clearSavedData, restoreSavedData, snapshotSavedData, type SavedDataSnapshot } from '~/lib/device-store';
import { catalog } from '~/tools/catalog';
import { Wordmark } from './Logo';

export function SiteHeader({ onShowShortcuts }: { onShowShortcuts?: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const current = enabledTools().find((id) => pathname === `/${id}`);
  return (
    <header className='sticky top-0 z-40 border-b border-line bg-canvas/92 backdrop-blur-sm'>
      <div className='mx-auto flex h-12 max-w-[1680px] items-center gap-2 px-3 sm:px-5'>
        <Link to='/' className='-ml-1 rounded-md px-1 py-1' aria-label={`${config.name} home`}>
          <Wordmark name={config.name} />
        </Link>
        <span className='mx-1 hidden h-4 w-px bg-line sm:block' aria-hidden />
        <ToolsMenu current={current} />
        <div className='ml-auto flex items-center gap-1'>
          {onShowShortcuts ? (
            <Button variant='ghost' size='sm' onClick={onShowShortcuts} aria-label='Keyboard shortcuts' className='hidden sm:inline-flex'>
              <kbd className='kbd'>?</kbd>
              <span className='text-ink-soft'>Shortcuts</span>
            </Button>
          ) : null}
          <SettingsPopover />
        </div>
      </div>
    </header>
  );
}

function ToolsMenu({ current }: { current?: string }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type='button'
          className='inline-flex h-8 items-center gap-1.5 rounded-[5px] px-2 text-[13px] font-medium text-ink hover:bg-ink/[0.06] data-[state=open]:bg-ink/[0.06]'
        >
          {current ? catalog[current as keyof typeof catalog].name : 'All tools'}
          <svg viewBox='0 0 12 12' className='size-3 text-ink-soft' aria-hidden>
            <path d='M3 4.5 6 7.5 9 4.5' fill='none' stroke='currentColor' strokeWidth='1.5' />
          </svg>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align='start'
          sideOffset={6}
          className='z-50 w-[min(92vw,340px)] rounded-[8px] bg-paper p-1 shadow-panel'
        >
          <DropdownMenu.Label className='px-2.5 pt-1.5 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-soft'>
            Tools
          </DropdownMenu.Label>
          {enabledTools().map((id, i) => (
            <DropdownMenu.Item key={id} asChild>
              <Link
                to={catalog[id].path}
                className='flex cursor-default items-baseline gap-3 rounded-[5px] px-2.5 py-1.5 text-[13px] outline-none data-[highlighted]:bg-ink/[0.06] aria-[current=page]:font-semibold'
              >
                <span className='num w-5 text-[11px] text-ink-soft'>{String(i + 1).padStart(2, '0')}</span>
                <span className='text-ink'>{catalog[id].name}</span>
                {id === current ? <span className='ml-auto size-1.5 self-center rounded-full bg-signal' aria-label='current' /> : null}
              </Link>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function SettingsPopover() {
  // idle → confirming (says what will go) → cleared (with Undo while open).
  const [step, setStep] = useState<'idle' | 'confirming' | 'cleared' | 'restored'>('idle');
  const [counts, setCounts] = useState<{ signatures: number; settings: number } | null>(null);
  const undo = useRef<SavedDataSnapshot | null>(null);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <Popover.Root
      onOpenChange={(open) => {
        setStep('idle');
        if (!open) undo.current = null;
        else snapshotSavedData().then((s) => setCounts({ signatures: s.signatures.length, settings: s.settings.length }));
      }}
    >
      <Popover.Trigger asChild>
        <Button variant='ghost' size='sm' aria-label='Settings'>
          <svg viewBox='0 0 16 16' aria-hidden>
            <path d='M2.5 4.5h7m3 0h1M2.5 11.5h1m3 0h7' stroke='currentColor' strokeWidth='1.4' fill='none' strokeLinecap='round' />
            <circle cx='11' cy='4.5' r='1.6' stroke='currentColor' strokeWidth='1.4' fill='none' />
            <circle cx='5' cy='11.5' r='1.6' stroke='currentColor' strokeWidth='1.4' fill='none' />
          </svg>
          <span className='hidden text-ink-soft sm:inline'>Settings</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align='end' sideOffset={6} className='z-50 w-[min(92vw,320px)] rounded-[8px] bg-paper p-4 shadow-panel'>
          <h2 className='text-sm font-semibold'>Saved on this device</h2>
          <p className='mt-1.5 text-[13px] leading-5 text-ink-soft'>
            {config.name} remembers your tool settings and your last {config.savedSignatures} signatures in this browser. Files are never stored.
          </p>
          {step === 'confirming' ? (
            <div className='mt-3 rounded-[6px] border border-line p-3'>
              <p className='text-[13px] leading-5'>
                Delete {counts?.signatures ? `${plural(counts.signatures, 'saved signature', 'saved signatures')} and ` : ''}your tool settings from this browser?
              </p>
              <div className='mt-2.5 flex gap-2'>
                <Button
                  variant='ink'
                  size='sm'
                  onClick={async () => {
                    undo.current = await snapshotSavedData();
                    await clearSavedData();
                    setCounts({ signatures: 0, settings: 0 });
                    setStep('cleared');
                  }}
                >
                  Delete
                </Button>
                <Button variant='ghost' size='sm' onClick={() => setStep('idle')}>
                  Keep
                </Button>
              </div>
            </div>
          ) : (
            <div className='mt-3 flex items-center gap-3'>
              {step === 'cleared' && undo.current ? (
                <Button
                  variant='outline'
                  size='sm'
                  onClick={async () => {
                    const snap = undo.current!;
                    undo.current = null;
                    await restoreSavedData(snap);
                    setCounts({ signatures: snap.signatures.length, settings: snap.settings.length });
                    setStep('restored');
                  }}
                >
                  Undo
                </Button>
              ) : (
                <Button variant='outline' size='sm' onClick={() => setStep('confirming')}>
                  Clear saved data…
                </Button>
              )}
              <span role='status' className='text-[12px] text-ink-soft'>
                {step === 'cleared' ? 'Cleared.' : step === 'restored' ? 'Restored.' : ''}
              </span>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
