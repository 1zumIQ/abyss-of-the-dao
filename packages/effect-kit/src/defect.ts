/**
 * Raises an error nobody handled to the runtime's uncaught-error handler, as
 * an exception thrown from a timer callback is. This module imports nothing.
 */
export function reportDefect(error: unknown): void {
  if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
  else queueMicrotask(() => { throw error; });
}
