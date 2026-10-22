import { settleRegistryOperationBeforeAbort } from './bounded-response';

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

function cancelResponseBodyBestEffort(
  response: Response,
  reason: unknown,
): void {
  try {
    const cancellation = response.body?.cancel(reason);
    void cancellation?.catch(() => undefined);
  } catch {
    // Representation rejection must not wait for or expose transport cleanup.
  }
}

async function readExactResponseBytes(
  response: Response,
  expectedByteLength: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) throw new WorkshopAuthenticatedResourceReadError(undefined, {
    stage: 'body', expectedBytes: expectedByteLength,
    receivedBytes: 0, reason: 'empty-body',
  });

  const output = new Uint8Array(expectedByteLength);
  let offset = 0;
  try {
    while (true) {
      const result = await settleRegistryOperationBeforeAbort(
        reader.read(),
        signal,
      );
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        throw new WorkshopAuthenticatedResourceReadError(undefined, {
          stage: 'body', expectedBytes: expectedByteLength,
          receivedBytes: offset, reason: 'chunk',
        });
      }
      if (offset + result.value.byteLength > expectedByteLength) {
        throw new WorkshopAuthenticatedResourceReadError(undefined, {
          stage: 'body', expectedBytes: expectedByteLength,
          receivedBytes: offset + result.value.byteLength, reason: 'byte-length',
        });
      }
      output.set(result.value, offset);
      offset += result.value.byteLength;
    }
  } catch (error) {
    void reader.cancel(signal.aborted ? signal.reason : error)
      .catch(() => undefined);
    if (signal.aborted || error instanceof WorkshopAuthenticatedResourceReadError) throw error;
    throw new WorkshopAuthenticatedResourceReadError({ cause: error }, {
      stage: 'body', expectedBytes: expectedByteLength, receivedBytes: offset,
    });
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // An aborted pending read releases its lock after cancellation settles.
    }
  }
  if (offset !== expectedByteLength) {
    throw new WorkshopAuthenticatedResourceReadError(undefined, {
      stage: 'body', expectedBytes: expectedByteLength,
      receivedBytes: offset, reason: 'byte-length',
    });
  }
  return output;
}

/**
 * Reads one authenticated immutable JSON resource into one exact-sized buffer.
 * Domain owners remain responsible for their own item and aggregate budgets.
 */
export async function readWorkshopAuthenticatedExactResourceBytes(
  rawResource: WorkshopAuthenticatedExactResource,
  options: Readonly<{
    fetch?: WorkshopAuthenticatedResourceFetch;
    signal: AbortSignal;
  }>,
): Promise<Uint8Array> {
  try {
    const resource = assertWorkshopAuthenticatedExactResource(rawResource);
    const fetchResource = resolveFetch(options.fetch);
    options.signal.throwIfAborted();
    const response = await settleRegistryOperationBeforeAbort(
      fetchResource(resource.url, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'force-cache',
        signal: options.signal,
        headers: { Accept: 'application/json' },
      }),
      options.signal,
    );
    try {
      assertAuthenticatedRepresentation(response, resource);
    } catch (error) {
      cancelResponseBodyBestEffort(response, error);
      throw error;
    }
    return await readExactResponseBytes(
      response,
      resource.byteLength,
      options.signal,
    );
  } catch (error) {
    if (options.signal.aborted) throw error;
    if (error instanceof WorkshopAuthenticatedResourceReadError) throw error;
    throw new WorkshopAuthenticatedResourceReadError({ cause: error }, {
      stage: 'fetch', expectedBytes: rawResource.byteLength,
    });
  }
}
