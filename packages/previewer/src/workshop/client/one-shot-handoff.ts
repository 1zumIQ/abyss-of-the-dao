'use client';

/**
 * A page-wide handoff from the Settings dialog to Local Preview. Publishing
 * replaces any handoff not yet taken; the first consumer takes it, and later
 * reads see none.
 */
export function createOneShotHandoff<Handoff>() {
  let pending: Handoff | null = null;
  const listeners = new Set<() => void>();
  const notifyListeners = () => {
    for (const listener of [...listeners]) listener();
  };
  return Object.freeze({
    publish(handoff: Handoff): void {
      pending = handoff;
      notifyListeners();
    },
    take(): Handoff | null {
      const taken = pending;
      pending = null;
      if (taken !== null) notifyListeners();
      return taken;
    },
    has(): boolean {
      return pending !== null;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
}

export type OneShotHandoff<Handoff> = ReturnType<typeof createOneShotHandoff<Handoff>>;
