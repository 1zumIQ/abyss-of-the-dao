/**
 * A response whose headers have arrived and whose body never does, until the
 * request's signal aborts, which is what a real fetch does with a stalled
 * body. `signal` is the one the request was sent with.
 */
export function stalledResponse(signal: AbortSignal | null | undefined): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener('abort', () => { controller.error(signal.reason); }, { once: true });
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
}
