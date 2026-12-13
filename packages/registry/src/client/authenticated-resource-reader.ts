import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

import { cancelResponseBodyBestEffort } from './bounded-response';

export type WorkshopAuthenticatedResourceFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopAuthenticatedExactResource = Readonly<{
  url: string;
  byteLength: number;
}>;

export class WorkshopAuthenticatedResourceReadError extends Error {
  constructor(
    options?: ErrorOptions,
    readonly diagnostic?: Readonly<{
      stage: 'response' | 'body' | 'fetch';
      expectedBytes: number;
      declaredBytes?: number;
      receivedBytes?: number;
      httpStatus?: number;
      reason?: 'representation' | 'content-length' | 'empty-body' | 'chunk' | 'byte-length';
    }>,
  ) {
    super('Workshop authenticated resource could not be read safely', options);
    this.name = 'WorkshopAuthenticatedResourceReadError';
  }
}

function resolveFetch(
  fetchOption: WorkshopAuthenticatedResourceFetch | undefined,
): WorkshopAuthenticatedResourceFetch {
  if (fetchOption) return fetchOption;
  if (typeof globalThis.fetch !== 'function') {
    throw new WorkshopAuthenticatedResourceReadError();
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
    throw new WorkshopAuthenticatedResourceReadError({ cause });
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
    throw new WorkshopAuthenticatedResourceReadError();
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
  if (
    !response.ok
    || response.redirected
    || response.type === 'opaqueredirect'
    || responseMediaType(response) !== 'application/json'
  ) {
    throw new WorkshopAuthenticatedResourceReadError(undefined, {
      stage: 'response', expectedBytes: resource.byteLength,
      httpStatus: response.status, reason: 'representation',
    });
  }

  const contentLength = response.headers.get('content-length');
  if (contentLength === null) return;
  if (!/^(?:0|[1-9][0-9]*)$/u.test(contentLength)) {
    throw new WorkshopAuthenticatedResourceReadError(undefined, {
      stage: 'response', expectedBytes: resource.byteLength,
      httpStatus: response.status, reason: 'content-length',
    });
  }
  const parsedContentLength = Number(contentLength);
  const contentEncoding = response.headers.get('content-encoding')
    ?.trim()
    .toLowerCase();
  if (
    !Number.isSafeInteger(parsedContentLength)
    || (
      (
        contentEncoding === undefined
        || contentEncoding === ''
        || contentEncoding === 'identity'
      )
      && parsedContentLength !== resource.byteLength
    )
  ) {
    throw new WorkshopAuthenticatedResourceReadError(undefined, {
      stage: 'response', expectedBytes: resource.byteLength,
      httpStatus: response.status, reason: 'content-length',
      ...(Number.isSafeInteger(parsedContentLength) ? { declaredBytes: parsedContentLength } : {}),
    });
  }
}

function interruptionReason(signal: AbortSignal | undefined): unknown {
  return signal?.aborted === true
    ? signal.reason
    : new DOMException('The operation was interrupted.', 'AbortError');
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
  signal: AbortSignal | undefined,
): Effect.fn.Return<Uint8Array, unknown> {
  const reader = response.body?.getReader();
  if (!reader) {
    return yield* Effect.fail(new WorkshopAuthenticatedResourceReadError(undefined, {
      stage: 'body', expectedBytes: expectedByteLength,
      receivedBytes: 0, reason: 'empty-body',
    }));
  }

  const output = new Uint8Array(expectedByteLength);
  let offset = 0;
  const readChunks = Effect.gen(function* (): Effect.fn.Return<void, unknown> {
    while (true) {
      const result = yield* Effect.tryPromise({ try: () => reader.read(), catch: (cause) => cause });
      if (result.done) return;
      if (!(result.value instanceof Uint8Array)) {
        return yield* Effect.fail(new WorkshopAuthenticatedResourceReadError(undefined, {
          stage: 'body', expectedBytes: expectedByteLength,
          receivedBytes: offset, reason: 'chunk',
        }));
      }
      if (offset + result.value.byteLength > expectedByteLength) {
        return yield* Effect.fail(new WorkshopAuthenticatedResourceReadError(undefined, {
          stage: 'body', expectedBytes: expectedByteLength,
          receivedBytes: offset + result.value.byteLength, reason: 'byte-length',
        }));
      }
      output.set(result.value, offset);
      offset += result.value.byteLength;
    }
  });
  yield* readChunks.pipe(
    Effect.catchDefect(Effect.fail),
    Effect.tapError((error) => cancelReaderQuietly(reader, error)),
    Effect.onInterrupt(() => cancelReaderQuietly(reader, interruptionReason(signal))),
    Effect.mapError((error) => (error instanceof WorkshopAuthenticatedResourceReadError
      ? error
      : new WorkshopAuthenticatedResourceReadError({ cause: error }, {
          stage: 'body', expectedBytes: expectedByteLength, receivedBytes: offset,
        }))),
    Effect.ensuring(Effect.sync(() => releaseReaderLock(reader))),
  );
  if (offset !== expectedByteLength) {
    return yield* Effect.fail(new WorkshopAuthenticatedResourceReadError(undefined, {
      stage: 'body', expectedBytes: expectedByteLength,
      receivedBytes: offset, reason: 'byte-length',
    }));
  }
  return output;
});

export type WorkshopAuthenticatedResourceReadOptions = Readonly<{
  fetch?: WorkshopAuthenticatedResourceFetch;
  /**
   * The caller's signal, handed to `fetch` as is. Without one the read is
   * cancelled by interrupting it.
   */
  signal?: AbortSignal;
}>;

/**
 * Reads one authenticated immutable JSON resource into one exact-sized buffer.
 * Domain owners remain responsible for their own item and aggregate budgets.
 */
export const readAuthenticatedExactResource = Effect.fn('registry.read-authenticated-resource')(function* (
  rawResource: WorkshopAuthenticatedExactResource,
  options: WorkshopAuthenticatedResourceReadOptions,
): Effect.fn.Return<Uint8Array, unknown> {
  const { signal } = options;
  return yield* Effect.gen(function* (): Effect.fn.Return<Uint8Array, unknown> {
    const resource = assertWorkshopAuthenticatedExactResource(rawResource);
    const fetchResource = resolveFetch(options.fetch);
    if (signal?.aborted === true) return yield* Effect.fail(signal.reason);
    const response = yield* Effect.tryPromise({
      try: (interrupted) => fetchResource(resource.url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'force-cache',
        signal: signal ?? interrupted,
        headers: { Accept: 'application/json' },
      }),
      catch: (cause) => cause,
    });
    yield* Effect.try({
      try: () => assertAuthenticatedRepresentation(response, resource),
      catch: (cause) => cause,
    }).pipe(Effect.tapError((error) => Effect.sync(() => cancelResponseBodyBestEffort(response, error))));
    return yield* readExactResponseBytes(response, resource.byteLength, signal);
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => {
      if (signal?.aborted === true) return error;
      if (error instanceof WorkshopAuthenticatedResourceReadError) return error;
      return new WorkshopAuthenticatedResourceReadError({ cause: error }, {
        stage: 'fetch', expectedBytes: rawResource.byteLength,
      });
    }),
  );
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
  return runPromise(readAuthenticatedExactResource(rawResource, options), { signal: options.signal });
}
