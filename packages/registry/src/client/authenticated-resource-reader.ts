import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { untilAborted } from '@daoyuan/effect-kit/dom';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { RequestFailureReason } from '@daoyuan/monitoring/request-failure';
import { declaredLengthApplies } from '@daoyuan/workshop-client/response/declared-length';

import { cancelResponseBodyBestEffort } from './bounded-response';

export type WorkshopAuthenticatedResourceFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopAuthenticatedExactResource = Readonly<{
  url: string;
  byteLength: number;
}>;

export type WorkshopAuthenticatedResourceFailureReason =
  | Extract<RequestFailureReason, 'request-failed' | 'response-interrupted' | 'http-status'>
  /** The caller asked for something other than one exact public resource. */
  | 'resource-invalid'
  | 'representation' | 'content-length' | 'empty-body' | 'chunk' | 'byte-length';

/**
 * Browsing a release and every Local Preview action that loads release
 * documents read them here, so the failure names the shared read, not the action.
 */
export class WorkshopAuthenticatedResourceReadError extends Error {
  readonly _tag = 'WorkshopAuthenticatedResourceReadError' as const;
  readonly component = 'registry_release_document' as const;
  declare readonly httpStatus?: number;

  constructor(
    readonly reason: WorkshopAuthenticatedResourceFailureReason,
    readonly stage: 'request' | 'fetch' | 'response' | 'body',
    options?: ErrorOptions,
    readonly diagnostic?: Readonly<{
      expectedBytes: number;
      declaredBytes?: number;
      receivedBytes?: number;
      httpStatus?: number;
    }>,
  ) {
    super('Workshop authenticated resource could not be read safely', options);
    this.name = 'WorkshopAuthenticatedResourceReadError';
    if (diagnostic?.httpStatus !== undefined) this.httpStatus = diagnostic.httpStatus;
  }
}

function resolveFetch(
  fetchOption: WorkshopAuthenticatedResourceFetch | undefined,
): WorkshopAuthenticatedResourceFetch {
  if (fetchOption) return fetchOption;
  if (typeof globalThis.fetch !== 'function') {
    throw new WorkshopAuthenticatedResourceReadError('request-failed', 'fetch');
  }
  return globalThis.fetch.bind(globalThis);
}

export function assertWorkshopAuthenticatedExactResource(
  input: WorkshopAuthenticatedExactResource,
): WorkshopAuthenticatedExactResource {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.url);
  } catch (cause) {
    throw new WorkshopAuthenticatedResourceReadError('resource-invalid', 'request', { cause });
  }
  if (
    parsedUrl.protocol !== 'https:'
    || parsedUrl.username !== ''
    || parsedUrl.password !== ''
    || parsedUrl.search !== ''
    || parsedUrl.hash !== ''
    || parsedUrl.toString() !== input.url
    || !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 1
  ) {
    throw new WorkshopAuthenticatedResourceReadError('resource-invalid', 'request');
  }
  return Object.freeze({ ...input });
}

function responseMediaType(response: Response): string | undefined {
  return response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();
}

function assertAuthenticatedRepresentation(
  response: Response,
  resource: WorkshopAuthenticatedExactResource,
): void {
  const reject = (reason: WorkshopAuthenticatedResourceFailureReason, declaredBytes?: number): never => {
    throw new WorkshopAuthenticatedResourceReadError(reason, 'response', undefined, {
      expectedBytes: resource.byteLength,
      httpStatus: response.status,
      ...(declaredBytes === undefined ? {} : { declaredBytes }),
    });
  };
  if (!response.ok) reject('http-status');
  if (
    response.redirected
    || response.type === 'opaqueredirect'
    || responseMediaType(response) !== 'application/json'
  ) reject('representation');

  const contentLength = response.headers.get('content-length');
  if (contentLength === null) return;
  if (!/^(?:0|[1-9][0-9]*)$/u.test(contentLength)) reject('content-length');
  const parsedContentLength = Number(contentLength);
  if (
    !Number.isSafeInteger(parsedContentLength)
    || (
      parsedContentLength !== resource.byteLength
      && declaredLengthApplies(response, parsedContentLength, resource.byteLength)
    )
  ) reject('content-length', Number.isSafeInteger(parsedContentLength) ? parsedContentLength : undefined);
}

/**
 * Cancels a body read without making its failure wait for transport cleanup:
 * a failed or stalled cancel adds nothing to the read's own outcome.
 */
function cancelReaderQuietly(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  reason: unknown,
): Effect.Effect<void> {
  return Effect.forkDetach(
    // The read's own outcome is already decided; a failed cancel adds nothing to it.
    Effect.ignore(Effect.tryPromise({ try: () => reader.cancel(reason), catch: (cause) => cause })),
    { startImmediately: true },
  ).pipe(Effect.asVoid);
}

function releaseReaderLock(reader: ReadableStreamDefaultReader<Uint8Array>): void {
  try {
    reader.releaseLock();
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- an aborted pending read releases its lock after cancellation settles
  } catch {}
}

const readExactResponseBytes = Effect.fn('registry.read-exact-response-bytes')(function* (
  response: Response,
  expectedByteLength: number,
): Effect.fn.Return<Uint8Array, unknown> {
  const bodyFailure = (
    reason: WorkshopAuthenticatedResourceFailureReason,
    receivedBytes: number,
    options?: ErrorOptions,
  ) => new WorkshopAuthenticatedResourceReadError(reason, 'body', options, {
    expectedBytes: expectedByteLength, receivedBytes,
  });
  const reader = response.body?.getReader();
  if (!reader) return yield* Effect.fail(bodyFailure('empty-body', 0));

  const output = new Uint8Array(expectedByteLength);
  let offset = 0;
  const readChunks = Effect.gen(function* (): Effect.fn.Return<void, unknown> {
    while (true) {
      const result = yield* Effect.tryPromise({ try: () => reader.read(), catch: (cause) => cause });
      if (result.done) return;
      if (!(result.value instanceof Uint8Array)) {
        return yield* Effect.fail(bodyFailure('chunk', offset));
      }
      if (offset + result.value.byteLength > expectedByteLength) {
        return yield* Effect.fail(bodyFailure('byte-length', offset + result.value.byteLength));
      }
      output.set(result.value, offset);
      offset += result.value.byteLength;
    }
  });
  yield* readChunks.pipe(
    Effect.onError((cause) => cancelReaderQuietly(
      reader,
      Cause.hasInterruptsOnly(cause) ? new DOMException('The operation was interrupted.', 'AbortError') : Cause.squash(cause),
    )),
    Effect.mapError((error) => (error instanceof WorkshopAuthenticatedResourceReadError
      ? error
      : bodyFailure('response-interrupted', offset, { cause: error }))),
    Effect.ensuring(Effect.sync(() => releaseReaderLock(reader))),
  );
  if (offset !== expectedByteLength) {
    // A response that declared the signed length and ended early was cut off.
    const cutOff = response.headers.get('content-length') === String(expectedByteLength);
    return yield* Effect.fail(bodyFailure(cutOff ? 'response-interrupted' : 'byte-length', offset));
  }
  return output;
});

export type WorkshopAuthenticatedResourceReadOptions = Readonly<{
  fetch?: WorkshopAuthenticatedResourceFetch;
  /** Cancel this caller's wait. Only the last reader can cancel the shared transport. */
  signal?: AbortSignal;
}>;

/** A transfer this old may have stalled, so a retry opens its own. */
const SHARED_TRANSFER_MAX_AGE_MS = 30_000;

type PendingResource = {
  startedAt: number;
  fiber: Fiber.Fiber<Uint8Array, unknown>;
  readers: number;
};

// These are public immutable GETs without credentials. Only overlap on the
// same transport is shared. No payload survives here after the read settles.
const pendingByTransport = new WeakMap<WorkshopAuthenticatedResourceFetch, Map<string, PendingResource>>();

function fetchResourceBytes(resource: WorkshopAuthenticatedExactResource, fetchResource: WorkshopAuthenticatedResourceFetch) {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (interrupted) => fetchResource(resource.url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'force-cache',
        signal: interrupted,
        headers: { Accept: 'application/json' },
      }),
      catch: (cause) => cause,
    });
    yield* Effect.try({
      try: () => assertAuthenticatedRepresentation(response, resource),
      catch: (cause) => cause,
    }).pipe(Effect.tapError((error) => Effect.sync(() => cancelResponseBodyBestEffort(response, error))));
    return yield* readExactResponseBytes(response, resource.byteLength);
  }).pipe(
    Effect.mapError((error) => {
      if (error instanceof WorkshopAuthenticatedResourceReadError) return error;
      return new WorkshopAuthenticatedResourceReadError('request-failed', 'fetch', { cause: error }, {
        expectedBytes: resource.byteLength,
      });
    }),
  );
}

/** A browser view and Preview can read one public object concurrently. Each
 * gets an owned buffer so transferring one cannot detach another reader's bytes. */
export const readAuthenticatedExactResource = Effect.fn('registry.read-authenticated-resource')(function* (
  rawResource: WorkshopAuthenticatedExactResource,
  options: WorkshopAuthenticatedResourceReadOptions,
): Effect.fn.Return<Uint8Array, unknown> {
  const { resource, fetchResource } = yield* Effect.try({
    try: () => ({
      resource: assertWorkshopAuthenticatedExactResource(rawResource),
      fetchResource: resolveFetch(options.fetch),
    }),
    catch: (cause) => cause,
  });
  const transport = options.fetch ?? globalThis.fetch;
  const key = `${resource.byteLength}:${resource.url}`;
  const acquire = Effect.gen(function* () {
    let pending = pendingByTransport.get(transport);
    if (!pending) {
      pending = new Map();
      pendingByTransport.set(transport, pending);
    }
    const now = yield* Clock.currentTimeMillis;
    const known = pending.get(key);
    if (known && now - known.startedAt < SHARED_TRANSFER_MAX_AGE_MS) {
      known.readers++;
      return known;
    }
    const fiber = yield* Effect.forkDetach(fetchResourceBytes(resource, fetchResource), {
      startImmediately: true, uninterruptible: false,
    });
    const read = { startedAt: now, fiber, readers: 1 };
    pending.set(key, read);
    fiber.addObserver(() => { if (pending.get(key) === read) pending.delete(key); });
    return read;
  });
  return yield* untilAborted(Effect.acquireUseRelease(
    acquire,
    (read) => Fiber.join(read.fiber).pipe(Effect.map(bytes => read.readers === 1 ? bytes : bytes.slice())),
    (read) => --read.readers === 0 ? Fiber.interrupt(read.fiber) : Effect.void,
  ), options.signal);
});

/**
 * Promise form of `readAuthenticatedExactResource`: aborting `signal` stops
 * the read and rejects with the signal's reason.
 */
export function readWorkshopAuthenticatedExactResourceBytes(
  rawResource: WorkshopAuthenticatedExactResource,
  options: Readonly<{
    fetch?: WorkshopAuthenticatedResourceFetch;
    signal: AbortSignal;
  }>,
): Promise<Uint8Array> {
  return runPromise(readAuthenticatedExactResource(rawResource, { fetch: options.fetch }), { signal: options.signal });
}
