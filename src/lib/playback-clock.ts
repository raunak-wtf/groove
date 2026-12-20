export function playableDuration(measured: number, catalog = 0) {
  if (Number.isFinite(measured) && measured > 0) return measured;
  return Number.isFinite(catalog) && catalog > 0 ? catalog : 0;
}

// Only publish actual media positions, never extrapolate through buffering.
export function createPlaybackClock() {
  let position = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => position,
    set(value: number) {
      if (!Number.isFinite(value) || value < 0 || value === position) return;
      position = value;
      for (const notify of listeners) notify();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
}
