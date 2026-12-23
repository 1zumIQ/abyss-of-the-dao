import * as Effect from 'effect/Effect';

import { dpopTokenExchangeErrorCodec } from '@daoyuan/auth/contracts';
import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  OPENING_DIRECTORY_MAX_RETRY_AFTER_SECONDS,
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  openingDirectoryHttpErrorCodec,
  type OpeningDirectoryErrorCode,
  type OpeningDirectoryErrorEvidence,
} from '@daoyuan/domain/opening/bridge';
import { OPENING_DIRECTORY_MAX_BYTES } from '@daoyuan/domain/opening/directory';
import { registryOpeningDirectoryApiPath } from '@daoyuan/registry/domain/routes';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';
import { readRegistryResponseBytesWithinLimit, RegistryResponseReadError } from '@daoyuan/registry/client/bounded-response';
import { parseHttpOrigin } from '@daoyuan/schema/origin';
import { portStep } from '@daoyuan/effect-kit/ports';
import { recordWorkshopRequestFailure } from '@daoyuan/workshop-client/data';
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';

export class OpeningDirectoryBridgeError extends Error {
  readonly _tag = 'OpeningDirectoryBridgeError' as const;
  readonly reason: string;
  declare readonly httpStatus?: number;

  constructor(
    readonly code: OpeningDirectoryErrorCode,
    readonly evidence: OpeningDirectoryErrorEvidence = { reason: 'response-body' },
    options?: ErrorOptions,
  ) {
    super(code, options); this.name = 'OpeningDirectoryBridgeError';
    this.reason = evidence.reason ?? code;
    if (evidence.httpStatus !== undefined) this.httpStatus = evidence.httpStatus;
  }
}

/** How long the bridge waits for one directory read before answering the parent with a timeout. */
const OPENING_DIRECTORY_LOAD_TIMEOUT_MILLISECONDS = 35_000;

const DIRECTORY_REPORT = { subsystem: 'registry', operation: 'read_opening_directory' } as const;

// The server's correlation header; only a valid UUID crosses to the parent.
function failureIdOf(headers: Headers): string | undefined {
  return readFailureIdHeader(headers) ?? undefined;
}

function retryAfterSeconds(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  return value !== null && /^\d{1,5}$/u.test(value) ? Math.min(Number(value), OPENING_DIRECTORY_MAX_RETRY_AFTER_SECONDS) : undefined;
}

// Preview reads through the consumer credential exchange, which refuses a
// consumer the signed-in grant does not cover before Workshop answers.
function isConsumerAuthorizationDenial(body: string): boolean {
  const decoded = dpopTokenExchangeErrorCodec.safeDecodeJson(body);
  return decoded.success && decoded.data.data.error === 'consumer-not-authorized';
}

const readUtf8Response = Effect.fn('registry.opening-directory.read-text')(function* (
  response: Response,
  maximumBytes: number,
): Effect.fn.Return<string, unknown> {
  if (response.body === null) return yield* Effect.fail(new OpeningDirectoryBridgeError('invalid-directory'));
  const bytes = yield* portStep((signal) => readRegistryResponseBytesWithinLimit(response, maximumBytes, signal)).pipe(
    Effect.mapError((error) => {
      if (!(error instanceof RegistryResponseReadError)) return error;
      // A transfer that broke off says nothing about the directory; it stays a transport failure.
      if (error.reason === 'response-interrupted') return error.cause ?? error;
      return new OpeningDirectoryBridgeError('invalid-directory', undefined, { cause: error });
    }),
  );
  return yield* Effect.try({
    try: () => new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    catch: (cause) => new OpeningDirectoryBridgeError('invalid-directory', undefined, { cause }),
  });
});

/**
 * Reads the opening directory through Workshop. A caller's `signal` is handed
 * to `fetcher` as is; without one, interrupting the read aborts it.
 */
export const readOpeningDirectory = Effect.fn('registry.opening-directory.read')(function* (
  fetcher: typeof fetch,
  callerSignal?: AbortSignal,
): Effect.fn.Return<string, unknown> {
  const response = yield* portStep((signal) => fetcher(registryOpeningDirectoryApiPath, {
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

/**
 * Files a failed read once and answers what the parent may know of it: fixed
 * codes and the failure ID under which the read was reported, here or by the
 * server. A refusal the parent recovers from, such as a missing sign-in, is
 * only named.
 */
function filedEvidence(error: OpeningDirectoryBridgeError): OpeningDirectoryErrorEvidence {
  const { code, evidence } = error;
  recordWorkshopRequestFailure(error, DIRECTORY_REPORT, {
    endpoint: registryOpeningDirectoryApiPath,
    status: evidence.httpStatus ?? null,
    code,
    failureId: evidence.failureId ?? null,
  });
  const failureId = evidence.failureId ?? workshopClientFailureDetails(error, DIRECTORY_REPORT).failureId;
  return { ...evidence, ...(failureId === null ? {} : { failureId }) };
}

/** The same bounded read handshake serves the data page and its access gate. */
export function installOpeningDirectoryBridge(
  frame: Window,
  load: (signal: AbortSignal) => Promise<string> = fetchOpeningDirectory,
  accessError?: OpeningDirectoryErrorCode,
  { runner = liveRunner, onSettled }: Readonly<{
    /** Runs the read deadline; tests pass a runner with a virtual clock. */
    runner?: EffectRunner;
    /** Receives how the current read ended: null, or the failure already filed. */
    onSettled?: (failure: OpeningDirectoryBridgeError | null) => void;
  }> = {},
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
    if (parseHttpOrigin(event.origin) === null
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
        encodeOpeningDirectoryBridgeMessage(data), event.origin,
      );
    };
    if (accessError) { respond({ type: 'error', nonce, requestId, code: accessError, reason: 'access-gate' }); return; }
    // The deadline interrupts the read, which aborts its request and body.
    current.await(portStep((signal) => load(signal)).pipe(
      Effect.timeoutOrElse({
        duration: OPENING_DIRECTORY_LOAD_TIMEOUT_MILLISECONDS,
        orElse: () => Effect.fail(new OpeningDirectoryBridgeError('unavailable', { reason: 'timeout' })),
      }),
      Effect.withSpan('registry.opening-directory-bridge.load'),
    ), (outcome) => {
      if (outcome.kind === 'succeeded') {
        respond({ type: 'result', nonce, requestId, directoryBytes: outcome.value });
        onSettled?.(null);
        return;
      }
      // A failure the read does not state itself is the network's.
      const error = outcome.error instanceof OpeningDirectoryBridgeError ? outcome.error
        : new OpeningDirectoryBridgeError('unavailable', { reason: 'transport' }, { cause: outcome.error });
      // Only fixed codes and correlation cross to the parent; the error itself stays here.
      respond({ type: 'error', nonce, requestId, code: error.code, ...filedEvidence(error) });
      // The parent may ask for a read that timed out again.
      if (error.evidence.reason === 'timeout' && activeKey === key) activeKey = null;
      onSettled?.(error);
    });
  }
  lifetime.listen(frame, 'message', onMessage);
  // This announces no identity, credentials or directory content. Subsequent
  // responses use the exact parent origin established by its load request.
  frame.parent.postMessage(encodeOpeningDirectoryBridgeMessage({ type: 'ready' }), '*');
  return () => { lifetime.close(); };
}
