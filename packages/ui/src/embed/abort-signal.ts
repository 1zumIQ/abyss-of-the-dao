type AbortSignalWithAny = typeof AbortSignal & {
  any?: (signals: AbortSignal[]) => AbortSignal;
};

/**
 * `AbortSignal.any()` where the engine provides it (Chrome 116+, Safari 17.4+).
 * The declared Scripts and Workshop browser baselines (Chrome 111+, Safari 16.4+)
 * and Android WebView 114 lack it, so otherwise this composes an equivalent
 * signal: it aborts with the reason of the first source to abort.
 *
 * The fallback detaches from every source once it aborts. Until then its
 * sources keep it reachable, so compose only signals whose lifetime bounds the
 * composite's use, such as a request scope and that request's deadline.
 */
export function anyAbortSignal(signals: Iterable<AbortSignal>): AbortSignal {
  const sources = Array.from(signals);
  const AbortSignalConstructor = globalThis.AbortSignal as AbortSignalWithAny;
  if (typeof AbortSignalConstructor.any === 'function') {
    return AbortSignalConstructor.any(sources);
  }

  const controller = new AbortController();
  const alreadyAborted = sources.find((source) => source.aborted);
  if (alreadyAborted) {
    controller.abort(alreadyAborted.reason);
    return controller.signal;
  }
  const listeners = sources.map((source) => [source, () => {
    detach();
    controller.abort(source.reason);
  }] as const);
  function detach(): void {
    for (const [source, listener] of listeners) {
      source.removeEventListener('abort', listener);
    }
  }
  for (const [source, listener] of listeners) {
    source.addEventListener('abort', listener, { once: true });
  }
  return controller.signal;
}
