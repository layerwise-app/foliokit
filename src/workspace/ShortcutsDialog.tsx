import { Dialog } from 'radix-ui';
import { useSyncExternalStore } from 'react';

const mod = () => (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl');

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const m = useModKey();
  const groups: { title: string; rows: [string[], string][] }[] = [
    {
      title: 'Files',
      rows: [
        [[m, 'O'], 'Open files'],
        [[m, 'S'], 'Run the tool, or download the result'],
        [['Esc'], 'Cancel a running job']
      ]
    },
    {
      title: 'Pages',
      rows: [
        [['←', '→', '↑', '↓'], 'Move focus between pages'],
        [['Space'], 'Select or deselect the focused page'],
        [['Shift', 'Click'], 'Select a range'],
        [[m, 'A'], 'Select all pages'],
        [['R'], 'Turn right 90°'],
        [['Shift', 'R'], 'Turn left 90°'],
        [['Delete'], 'Remove selected pages'],
        [[m, '←'], 'Move pages earlier'],
        [[m, '→'], 'Move pages later'],
        [[m, 'Z'], 'Undo'],
        [['Shift', m, 'Z'], 'Redo']
      ]
    },
    { title: 'Help', rows: [[['?'], 'Show this list']] }
  ];
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className='fixed inset-0 z-50 bg-ink/25' />
        <Dialog.Content className='fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[min(94vw,520px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-[10px] bg-paper p-5 shadow-panel sm:p-6'>
          <div className='flex items-baseline justify-between'>
            <Dialog.Title className='text-base font-semibold'>Keyboard shortcuts</Dialog.Title>
            <Dialog.Close className='rounded-[4px] px-1.5 text-[13px] text-ink-soft hover:text-ink'>Close</Dialog.Close>
          </div>
          <Dialog.Description className='sr-only'>Every action in the workspace works from the keyboard.</Dialog.Description>
          {groups.map((g) => (
            <section key={g.title} className='mt-5'>
              <h3 className='text-[11px] font-medium uppercase tracking-[0.08em] text-ink-soft'>{g.title}</h3>
              <dl className='mt-2 divide-y divide-line'>
                {g.rows.map(([keys, what]) => (
                  <div key={what} className='flex items-center justify-between gap-4 py-2 text-[13px]'>
                    <dt>{what}</dt>
                    <dd className='flex shrink-0 gap-1'>
                      {keys.map((k) => (
                        <kbd key={k} className='kbd'>
                          {k}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const noSubscribe = () => () => {};

/** ⌘ on Apple devices, Ctrl elsewhere. Server HTML says Ctrl, then hydration corrects it. */
export function useModKey() {
  return useSyncExternalStore(noSubscribe, mod, () => 'Ctrl');
}
