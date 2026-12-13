import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { dpopTokenExchangeErrorCodec } from '@daoyuan/auth/contracts';
import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  openingDirectoryHttpErrorCodec,
  type OpeningDirectoryErrorCode,
  type OpeningDirectoryErrorEvidence,
} from '@daoyuan/domain/opening/bridge';
import { OPENING_DIRECTORY_MAX_BYTES } from '@daoyuan/domain/opening/directory';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';

import { portCall } from './effect-port';

export class OpeningDirectoryBridgeError extends Error {
  constructor(
    readonly code: OpeningDirectoryErrorCode,
    readonly evidence: OpeningDirectoryErrorEvidence = { reason: 'response-body' },
    options?: ErrorOptions,
  ) {
    super(code, options); this.name = 'OpeningDirectoryBridgeError';
  }
}

/** How long the bridge waits for one directory read before answering the parent with a timeout. */
const OPENING_DIRECTORY_LOAD_TIMEOUT_MILLISECONDS = 35_000;

/** A directory read that outlasted its deadline; it never crosses to the parent. */
class OpeningDirectoryLoadTimedOut extends Data.TaggedError('OpeningDirectoryLoadTimedOut')<{
  readonly timeoutMs: number;
}> {}

// The server's correlation header; only a valid UUID crosses to the parent.
function failureIdOf(headers: Headers): string | undefined {
  return readFailureIdHeader(headers) ?? undefined;
}

function retryAfterSeconds(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  return value !== null && /^\d{1,5}$/u.test(value) ? Math.min(Number(value), 86_400) : undefined;
}

// Preview reads through the consumer credential exchange, which refuses a
// consumer the signed-in grant does not cover before Workshop answers.
function isConsumerAuthorizationDenial(body: string): boolean {
  const decoded = dpopTokenExchangeErrorCodec.safeDecodeJson(body);
  return decoded.success && decoded.data.data.error === 'consumer-not-authorized';
}

/**
 * Cancels a body read without making its failure wait for transport cleanup:
 * the read's own outcome stands, and a failed cancel adds nothing to it.
 */
function cancelQuietly(cancel: () => PromiseLike<void>): Effect.Effect<void> {
  return Effect.forkDetach(
    // The read already failed or was stopped; its cancel's outcome changes nothing.
    Effect.ignore(portCall(() => cancel())),
    { startImmediately: true },
  ).pipe(Effect.asVoid);
}

function releaseQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    reader.releaseLock();
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- an interrupted pending read releases its lock after cancellation settles
  } catch {}
}

const readUtf8Response = Effect.fn('registry.opening-directory.read-text')(function* (
  response: Response,
  maximumBytes: number,
): Effect.fn.Return<string, unknown> {
  const body = response.body;
  if (body === null) return yield* Effect.fail(new OpeningDirectoryBridgeError('invalid-directory'));
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) > maximumBytes)) {
    yield* cancelQuietly(() => body.cancel());
    return yield* Effect.fail(new OpeningDirectoryBridgeError('invalid-directory'));
  }
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const decode = (bytes?: Uint8Array, stream = false) => Effect.try({
    try: () => decoder.decode(bytes, { stream }),
    catch: (cause) => new OpeningDirectoryBridgeError('invalid-directory', undefined, { cause }),
  });
  const text: string[] = [];
  let byteLength = 0;
  return yield* Effect.gen(function* (): Effect.fn.Return<string, unknown> {
    while (true) {
      const result = yield* portCall(() => reader.read());
      if (result.done) break;
      byteLength += result.value.byteLength;
      if (byteLength > maximumBytes) return yield* Effect.fail(new OpeningDirectoryBridgeError('invalid-directory'));
      text.push(yield* decode(result.value, true));
    }
    text.push(yield* decode());
    return text.join('');
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.tapError(() => cancelQuietly(() => reader.cancel())),
    Effect.onInterrupt(() => cancelQuietly(() => reader.cancel())),
    Effect.ensuring(Effect.sync(() => releaseQuietly(reader))),
  );
});

/**
 * Reads the opening directory through Workshop. A caller's `signal` is handed
 * to `fetcher` as is; without one, interrupting the read aborts it.
 */
export const readOpeningDirectory = Effect.fn('registry.opening-directory.read')(function* (
  fetcher: typeof fetch,
  callerSignal?: AbortSignal,
): Effect.fn.Return<string, unknown> {
  const response = yield* portCall((signal) => fetcher('/workshop/api/registry/opening-directory', {
    credentials: 'same-origin', cache: 'no-store', signal: callerSignal ?? signal,
  }));
  if (!response.ok) {
    // A bare 403 never asks for another account: Production reads are public,
    // so only a structured denial below means access policy refused this read.
    let code: OpeningDirectoryErrorCode = response.status === 401 ? 'unauthenticated'
      : response.status === 409 ? 'incompatible' : 'unavailable';
    const body = yield* readUtf8Response(response, 4096).pipe(
      // A proxy response may have no bounded JSON error body; the status code above stands.
      Effect.orElseSucceed(() => null),
    );
    if (body !== null) {
      const decoded = openingDirectoryHttpErrorCodec.safeDecodeJson(body);
      if (decoded.success) code = decoded.data.data.code;
      else if (response.status === 403 && isConsumerAuthorizationDenial(body)) code = 'forbidden';
    }
    const failureId = failureIdOf(response.headers);
    const retryAfter = retryAfterSeconds(response.headers);
    return yield* Effect.fail(new OpeningDirectoryBridgeError(code, {
      reason: 'http-status', httpStatus: response.status,
      ...(failureId ? { failureId } : {}), ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
    }));
  }
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return yield* Effect.fail(new OpeningDirectoryBridgeError('invalid-directory'));
  }
  return yield* readUtf8Response(response, OPENING_DIRECTORY_MAX_BYTES);
});

/** Promise form of `readOpeningDirectory`: aborting `signal` stops the read and rejects with its reason. */
export function fetchOpeningDirectory(signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<string> {
  return runPromise(readOpeningDirectory(fetcher, signal), { signal });
}

/** The same bounded read handshake serves the data page and its access gate. */
export function installOpeningDirectoryBridge(
  frame: Window,
  load: (signal: AbortSignal) => Promise<string> = fetchOpeningDirectory,
  accessError?: OpeningDirectoryErrorCode,
  /** Runs the read deadline; tests pass a runner with a virtual clock. */
  { runner = liveRunner }: Readonly<{ runner?: EffectRunner }> = {},
): () => void {
  if (frame.parent === frame) return () => undefined;
  // The bridge's listener and its current read end with it; each read has
  // its own nested lifetime, which a newer read or the bridge closes.
  const lifetime = createLifetime(runner);
  let parentOrigin: string | null = null;
  let activeKey: string | null = null;
  let read: Lifetime | null = null;
  function onMessage(event: MessageEvent<unknown>) {
    if (lifetime.closed || event.source !== frame.parent) return;
    let origin: URL;
    try { origin = new URL(event.origin); } catch { return; }
    if (!['https:', 'http:'].includes(origin.protocol) || origin.origin !== event.origin
      || (parentOrigin !== null && parentOrigin !== event.origin)) return;
    const parsed = openingDirectoryBridgeMessageSchemaV1.safeParse(event.data);
    if (!parsed.success || parsed.data.data.type !== 'load') return;
    const { nonce, requestId } = parsed.data.data;
    const key = `${nonce}:${requestId}`;
    if (key === activeKey) return;
    parentOrigin ??= event.origin;
    activeKey = key;
    read?.close();
    const current = lifetime.child();
    read = current;
    const respond = (data: Parameters<typeof encodeOpeningDirectoryBridgeMessage>[0]) => {
      if (!lifetime.closed && activeKey === key) frame.parent.postMessage(
        encodeOpeningDirectoryBridgeMessage(data), origin.origin,
      );
    };
    if (accessError) { respond({ type: 'error', nonce, requestId, code: accessError, reason: 'access-gate' }); return; }
    // The deadline interrupts the read, which aborts its request and body.
    current.await(Effect.tryPromise({ try: (signal) => load(signal), catch: (cause) => cause }).pipe(
      Effect.timeoutOrElse({
        duration: OPENING_DIRECTORY_LOAD_TIMEOUT_MILLISECONDS,
        orElse: () => Effect.fail(new OpeningDirectoryLoadTimedOut({ timeoutMs: OPENING_DIRECTORY_LOAD_TIMEOUT_MILLISECONDS })),
      }),
      Effect.withSpan('registry.opening-directory-bridge.load'),
    ), (outcome) => {
      if (outcome.kind === 'succeeded') {
        respond({ type: 'result', nonce, requestId, directoryBytes: outcome.value });
        return;
      }
      const { error } = outcome;
      // Only fixed codes and correlation cross to the parent; the error itself stays here.
      if (error instanceof OpeningDirectoryLoadTimedOut) {
        respond({ type: 'error', nonce, requestId, code: 'unavailable', reason: 'timeout' });
        if (activeKey === key) activeKey = null;
      } else if (error instanceof OpeningDirectoryBridgeError) {
        respond({ type: 'error', nonce, requestId, code: error.code, ...error.evidence });
      } else {
        respond({ type: 'error', nonce, requestId, code: 'unavailable', reason: 'transport' });
      }
    });
  }
  lifetime.listen(frame, 'message', onMessage);
  // This announces no identity, credentials or directory content. Subsequent
  // responses use the exact parent origin established by its load request.
  frame.parent.postMessage(encodeOpeningDirectoryBridgeMessage({ type: 'ready' }), '*');
  return () => { lifetime.close(); };
}
