import 'server-only';

import {
  BlobNotFoundError,
  BlobServiceRateLimited,
  get as vercelGet,
  head as vercelHead,
} from '@vercel/blob';
import { z } from 'zod';

import {
  WorkshopBlobReadIntegrityError,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobMetadata,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobRead,
  type WorkshopBlobReadOptions,
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobStorePort,
} from '@/platform/blob';
import type { WorkshopRuntimeBlobConfig } from './runtime-config';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProtocolError,
  WorkshopBlobRateLimitedError,
} from './errors';

type VercelGet = typeof vercelGet;
type VercelHead = typeof vercelHead;

export type VercelBlobReadOperations = Readonly<{
  get: VercelGet;
  head: VercelHead;
}>;

export const defaultVercelBlobReadOperations = Object.freeze({
  get: vercelGet,
  head: vercelHead,
} satisfies VercelBlobReadOperations);

const identityEncodingHeaders = Object.freeze({
  'accept-encoding': 'identity',
});

export const WORKSHOP_BLOB_OPERATION_TIMEOUT_MS = 30_000;

export const blobPathnameSchema = z.string().min(1).max(1_024).regex(/^[^\u0000\r\n]+$/u);
export const contentTypeSchema = z.string().min(1).max(255).regex(
  /^[a-z0-9!#$&^_.+-]+\/(?:[a-z0-9!#$&^_.+-]+|\*)$/iu,
);
export const providerUrlSchema = z.url().max(4_096).transform(
  (value) => new URL(value).toString(),
);
export const providerTextSchema = z.string().min(1).max(4_096);
export const providerBlobIdentitySchema = z.object({
  pathname: blobPathnameSchema,
  url: providerUrlSchema,
  downloadUrl: providerUrlSchema,
  contentType: contentTypeSchema,
  contentDisposition: providerTextSchema,
  etag: providerTextSchema,
});
const providerHeadResultSchema = providerBlobIdentitySchema.extend({
  cacheControl: z.string().max(4_096),
  size: z.number().int().nonnegative().safe(),
  uploadedAt: z.date(),
});
const providerGetBlobBaseSchema = providerBlobIdentitySchema.extend({
  cacheControl: z.string().max(4_096),
  uploadedAt: z.date(),
});
const readableBlobStreamSchema = z.custom<ReadableStream<Uint8Array>>(
  (value) => value instanceof ReadableStream,
  'Vercel Blob response stream is invalid',
);
const providerGetResultSchema = z.discriminatedUnion('statusCode', [
  z.object({
    statusCode: z.literal(200),
    stream: readableBlobStreamSchema,
    blob: providerGetBlobBaseSchema.extend({
      contentType: contentTypeSchema,
      size: z.number().int().nonnegative().safe(),
    }),
  }),
  z.object({
    statusCode: z.literal(304),
    stream: z.null(),
    blob: providerGetBlobBaseSchema.extend({
      contentType: z.null(),
      size: z.null(),
    }),
  }),
]);

type ProviderHeadResult = z.infer<typeof providerHeadResultSchema>;
type ProviderGetResult = z.infer<typeof providerGetResultSchema>;
function parseProviderHeadResult(value: unknown): ProviderHeadResult {
  const parsed = providerHeadResultSchema.safeParse(value);
  if (!parsed.success) throw new WorkshopBlobProtocolError('provider');
  return parsed.data;
}

async function parseProviderGetResult(value: unknown): Promise<ProviderGetResult | null> {
  if (value === null) return null;
  const parsed = providerGetResultSchema.safeParse(value);
  if (parsed.success) return parsed.data;

  const readable = z.object({ stream: readableBlobStreamSchema }).safeParse(value);
  if (readable.success) {
    try {
      await readable.data.stream.cancel(new WorkshopBlobProtocolError('provider'));
    } catch {
      // The protocol error remains the stable boundary failure even if cleanup fails.
    }
  }
  throw new WorkshopBlobProtocolError('provider');
}

function requireBodyTimeout(timeoutMs: number | undefined): number | undefined {
  if (timeoutMs === undefined) return undefined;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError('bodyTimeoutMs must be a positive safe integer');
  }
  return timeoutMs;
}

type BoundedOperation = Readonly<{
  signal: AbortSignal;
  dispose: () => void;
}>;

export function createWorkshopVercelBoundedOperation(signals: readonly (AbortSignal | undefined)[]): BoundedOperation {
  const controller = new AbortController();
  const activeSignals = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  const removers: Array<() => void> = [];
  const forwardAbort = (signal: AbortSignal) => {
    if (!controller.signal.aborted) {
      controller.abort(signal.reason ?? new DOMException('Operation aborted', 'AbortError'));
    }
  };

  for (const signal of activeSignals) {
    if (signal.aborted) {
      forwardAbort(signal);
      break;
    }
    const listener = () => forwardAbort(signal);
    signal.addEventListener('abort', listener, { once: true });
    removers.push(() => signal.removeEventListener('abort', listener));
  }

  const timeout = setTimeout(() => {
    if (!controller.signal.aborted) controller.abort(new WorkshopBlobOperationTimeoutError());
  }, WORKSHOP_BLOB_OPERATION_TIMEOUT_MS);
  timeout.unref();

  return Object.freeze({
    signal: controller.signal,
    dispose() {
      clearTimeout(timeout);
      for (const remove of removers) remove();
    },
  });
}

export async function runWorkshopVercelBounded<Result>(
  signals: readonly (AbortSignal | undefined)[],
  operation: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const bounded = createWorkshopVercelBoundedOperation(signals);
  try {
    bounded.signal.throwIfAborted();
    return await raceWorkshopVercelWithAbort(operation(bounded.signal), bounded.signal);
  } catch (error) {
    if (error instanceof BlobServiceRateLimited) {
      const retryAfterMs = Number.isFinite(error.retryAfter) && error.retryAfter > 0
        ? Math.ceil(error.retryAfter * 1_000)
        : undefined;
      throw new WorkshopBlobRateLimitedError(retryAfterMs, { cause: error });
    }
    throw error;
  } finally {
    bounded.dispose();
  }
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

export function raceWorkshopVercelWithAbort<Result>(operation: Promise<Result>, signal: AbortSignal): Promise<Result> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    signal.addEventListener('abort', abort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function mapHeadMetadata<Access extends WorkshopBlobAccess>(
  result: ProviderHeadResult,
  access: Access,
): WorkshopBlobMetadata<Access> {
  const common = Object.freeze({
    pathname: result.pathname,
    url: result.url,
    contentType: result.contentType,
    contentDisposition: result.contentDisposition,
    cacheControl: result.cacheControl,
    etag: result.etag,
    size: result.size,
    uploadedAt: result.uploadedAt,
  });
  return (access === 'public'
    ? Object.freeze({ ...common, downloadUrl: result.downloadUrl })
    : common) as WorkshopBlobMetadata<Access>;
}

function mapGetResult<Access extends WorkshopBlobAccess>(
  result: Extract<ProviderGetResult, { statusCode: 200 }>,
  access: Access,
  stream?: ReadableStream<Uint8Array>,
): WorkshopBlobRead<Access> | null {
  if (result.statusCode !== 200) return null;
  const metadata = mapHeadMetadata({
    ...result.blob,
    cacheControl: result.blob.cacheControl,
  }, access);
  return Object.freeze({
    stream: stream ?? result.stream,
    metadata,
  });
}

function monitorBlobStream(
  stream: ReadableStream<Uint8Array>,
  expectedSize: number,
  signal?: AbortSignal,
  bodyTimeoutMs?: number,
): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  let settled = false;
  let released = false;
  let byteLength = 0;
  let bodyTimeout: ReturnType<typeof setTimeout> | undefined;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const release = () => {
    if (released) return;
    released = true;
    reader.releaseLock();
  };
  const settle = () => {
    if (settled) return false;
    settled = true;
    signal?.removeEventListener('abort', abort);
    if (bodyTimeout !== undefined) clearTimeout(bodyTimeout);
    return true;
  };
  const fail = (reason: unknown) => {
    if (!settle()) return;
    controller?.error(reason);
    void reader.cancel(reason).then(release, release);
  };
  const abort = () => {
    if (signal) fail(abortReason(signal));
  };

  return new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController;
      if (signal?.aborted) abort();
      else {
        signal?.addEventListener('abort', abort, { once: true });
        if (bodyTimeoutMs !== undefined) {
          bodyTimeout = setTimeout(() => {
            fail(new WorkshopBlobBodyTimeoutError(bodyTimeoutMs));
          }, bodyTimeoutMs);
          bodyTimeout.unref();
        }
      }
    },
    async pull(streamController) {
      try {
        const result = await reader.read();
        if (settled) return;
        if (result.done) {
          if (byteLength !== expectedSize) {
            fail(new WorkshopBlobReadIntegrityError());
            return;
          }
          settle();
          streamController.close();
          release();
          return;
        }
        byteLength += result.value.byteLength;
        if (byteLength > expectedSize) {
          fail(new WorkshopBlobReadIntegrityError());
          return;
        }
        streamController.enqueue(result.value);
      } catch (error) {
        if (settle()) streamController.error(error);
        release();
      }
    },
    async cancel(reason) {
      if (!settle()) return;
      try {
        await reader.cancel(reason);
      } finally {
        release();
      }
    },
  });
}

export async function headWorkshopVercelBlob<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobReadOperations,
  pathname: ServerOwnedBlobPathname,
  options?: WorkshopBlobOperationOptions,
): Promise<WorkshopBlobMetadata<Access> | null> {
  return runWorkshopVercelBounded([options?.signal], async (signal) => {
    try {
      return mapHeadMetadata(parseProviderHeadResult(
        await operations.head(pathname, {
          token,
          abortSignal: signal,
        }),
      ), access);
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  });
}

export async function readWorkshopVercelBlob<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobReadOperations,
  pathname: ServerOwnedBlobPathname,
  options: WorkshopBlobReadOptions | undefined,
  useCache: boolean,
): Promise<WorkshopBlobRead<Access> | null> {
  const bodyTimeoutMs = requireBodyTimeout(options?.bodyTimeoutMs);
  const bounded = createWorkshopVercelBoundedOperation([options?.signal]);
  try {
    bounded.signal.throwIfAborted();
    const result = await parseProviderGetResult(await raceWorkshopVercelWithAbort(operations.get(pathname, {
      access,
      token,
      useCache,
      // The Blob CDN may Brotli-compress JSON without a Content-Length. In that
      // case the SDK reports size 0 while fetch exposes the decompressed stream,
      // defeating the adapter's exact streamed-size integrity check.
      headers: identityEncodingHeaders,
      abortSignal: bounded.signal,
    }), bounded.signal));
    if (result === null || result.statusCode !== 200) {
      bounded.dispose();
      return null;
    }
    bounded.dispose();
    return mapGetResult(
      result,
      access,
      monitorBlobStream(
        result.stream,
        result.blob.size,
        options?.signal,
        bodyTimeoutMs,
      ),
    );
  } catch (error) {
    bounded.dispose();
    throw error;
  }
}

export async function rejectWorkshopProviderBlobRead(
  blob: WorkshopBlobRead,
): Promise<never> {
  const protocolError = new WorkshopBlobProtocolError('provider');
  try {
    await blob.stream.cancel(protocolError);
  } catch {
    // The protocol error remains stable when provider stream cleanup fails.
  }
  throw protocolError;
}

export function createVercelBlobReadStore<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobReadOperations = defaultVercelBlobReadOperations,
): Pick<WorkshopBlobStorePort<Access>, 'access' | 'get' | 'head'> {
  const useCache = access === 'public';
  return Object.freeze({
    access,
    get: (pathname: ServerOwnedBlobPathname, options?: WorkshopBlobReadOptions) => (
      readWorkshopVercelBlob(access, token, operations, pathname, options, useCache)
    ),
    head: (
      pathname: ServerOwnedBlobPathname,
      options?: WorkshopBlobOperationOptions,
    ) => headWorkshopVercelBlob(access, token, operations, pathname, options),
  });
}

export function createVercelBlobReadPlatform(
  config: WorkshopRuntimeBlobConfig,
  operations: VercelBlobReadOperations = defaultVercelBlobReadOperations,
): WorkshopBlobReadPlatformPort {
  const publicStore = createVercelBlobReadStore('public', config.publicToken, operations);
  const privateStore = createVercelBlobReadStore('private', config.privateToken, operations);
  return Object.freeze({
    environment: config.environment,
    publicStore: Object.freeze({ access: publicStore.access, get: publicStore.get }),
    privateStore: Object.freeze({ access: privateStore.access, get: privateStore.get }),
  });
}
