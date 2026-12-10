import { useSyncExternalStore } from 'react';

// Phones and tablets: a touch screen, or a window too narrow for the
// side-by-side workspace. These get tap-first hints and visible page buttons.
const QUERY = '(pointer: coarse), (max-width: 1023px)';

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

export function useTouchLayout(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  );
}
