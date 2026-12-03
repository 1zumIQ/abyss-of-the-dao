type Listener = (...args: unknown[]) => unknown;

/** Native dispatch snapshots the listeners and awaits each one in registration order. */
export function createSillyTavernEmitter() {
  const events = new Map<string, Listener[]>();
  const on = (event: string, listener: Listener) => {
    events.set(event, [...(events.get(event) ?? []), listener]);
  };
  const removeListener = (event: string, listener: Listener) => {
    const listeners = events.get(event) ?? [];
    const index = listeners.indexOf(listener);
    if (index >= 0) listeners.splice(index, 1);
  };
  return {
    on,
    removeListener,
    makeFirst(event: string, listener: Listener) {
      removeListener(event, listener);
      events.set(event, [listener, ...(events.get(event) ?? [])]);
    },
    async emit(event: string, ...args: unknown[]): Promise<void> {
      for (const listener of [...(events.get(event) ?? [])]) await listener(...args);
    },
    count: (event: string) => events.get(event)?.length ?? 0,
    subscribed: () => [...events].filter(([, listeners]) => listeners.length > 0).map(([event]) => event),
  };
}
