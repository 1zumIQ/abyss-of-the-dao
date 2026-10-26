import 'server-only';

import { get as vercelGet } from '@vercel/blob';
import { z } from 'zod';

import {
  buildRegistryCurrentBlobPathname,
  WorkshopBlobReadIntegrityError,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobMetadata,
  type WorkshopBlobRead,
  type WorkshopBlobReadOptions,
  type WorkshopRegistryReadinessBlobPort,
} from '@daoyuan/blob/workshop';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProtocolError,
  WorkshopBlobProviderConfigurationError,
} from '@daoyuan/blob/workshop/server';

/**
 * Read-only source for `registry:adopt-current:*`, which adopts the Registry
 * history of the retired Vercel Workshop stores. Workshop runtime storage is
 * R2; nothing here writes to or serves from Vercel Blob.
 */

export type LegacyVercelBlobEnvironment = 'preview' | 'production';

export type LegacyVercelBlobConfig = Readonly<{
  environment: LegacyVercelBlobEnvironment;
  publicToken: string;
  privateToken: string;
}>;

type LegacyVercelBlobTokenVariable =
  | 'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN'
  | 'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN'
  | 'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN'
  | 'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN';

export class LegacyVercelBlobConfigurationError
  extends WorkshopBlobProviderConfigurationError {
  constructor(
    readonly environment: LegacyVercelBlobEnvironment,
    readonly variableName: LegacyVercelBlobTokenVariable,
    options?: ErrorOptions,
  ) {
    super(`Workshop ${environment} legacy Blob configuration is invalid`, options);
    this.name = 'LegacyVercelBlobConfigurationError';
  }
}

const blobTokenSchema = z.string()
  .min(1)
  .max(4_096)
  .regex(/^\S+$/u, { message: 'Blob token must not contain whitespace' });

const tokenVariables = Object.freeze({
  production: Object.freeze({
    public: 'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN',
    private: 'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN',
  }),
  preview: Object.freeze({
    public: 'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
    private: 'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
  }),
} satisfies Record<
  LegacyVercelBlobEnvironment,
  Record<'public' | 'private', LegacyVercelBlobTokenVariable>
>);

export function resolveLegacyVercelBlobConfig(
  target: LegacyVercelBlobEnvironment,
  environment: Readonly<Record<string, string | undefined>>,
): LegacyVercelBlobConfig {
  const variables = tokenVariables[target];
  const publicToken = blobTokenSchema.safeParse(environment[variables.public]);
  if (!publicToken.success) {
    throw new LegacyVercelBlobConfigurationError(target, variables.public);
  }
  const privateToken = blobTokenSchema.safeParse(environment[variables.private]);
  if (!privateToken.success || publicToken.data === privateToken.data) {
    throw new LegacyVercelBlobConfigurationError(target, variables.private);
  }
  return Object.freeze({
    environment: target,
    publicToken: publicToken.data,
    privateToken: privateToken.data,
  });
}

export type LegacyVercelBlobReadOperations = Readonly<{
  get: typeof vercelGet;
}>;

const defaultOperations = Object.freeze({
  get: vercelGet,
} satisfies LegacyVercelBlobReadOperations);

// The Blob CDN may Brotli-compress JSON without a Content-Length. The SDK then
// reports size 0 while fetch exposes the decompressed stream, defeating the
// exact streamed-size integrity check.
const identityEncodingHeaders = Object.freeze({
  'accept-encoding': 'identity',
});

export const LEGACY_VERCEL_BLOB_OPERATION_TIMEOUT_MS = 30_000;

const blobPathnameSchema = z.string().min(1).max(1_024).regex(/^[^\u0000\r\n]+$/u);
const contentTypeSchema = z.string().min(1).max(255).regex(
  /^[a-z0-9!#$&^_.+-]+\/(?:[a-z0-9!#$&^_.+-]+|\*)$/iu,
);
const providerUrlSchema = z.url().max(4_096).transform(
  (value) => new URL(value).toString(),
);
const providerTextSchema = z.string().min(1).max(4_096);
const providerGetBlobBaseSchema = z.object({
  pathname: blobPathnameSchema,
  url: providerUrlSchema,
  downloadUrl: providerUrlSchema,
  contentType: contentTypeSchema,
  contentDisposition: providerTextSchema,
  etag: providerTextSchema,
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

type ProviderGetResult = z.infer<typeof providerGetResultSchema>;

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

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

type BoundedOperation = Readonly<{
  signal: AbortSignal;
  dispose: () => void;
}>;

function createBoundedOperation(callerSignal: AbortSignal | undefined): BoundedOperation {
  const controller = new AbortController();
  let removeCallerListener: (() => void) | undefined;
  if (callerSignal?.aborted) {
    controller.abort(abortReason(callerSignal));
  } else if (callerSignal) {
    const listener = () => controller.abort(abortReason(callerSignal));
    callerSignal.addEventListener('abort', listener, { once: true });
    removeCallerListener = () => callerSignal.removeEventListener('abort', listener);
  }

  const timeout = setTimeout(() => {
    if (!controller.signal.aborted) controller.abort(new WorkshopBlobOperationTimeoutError());
  }, LEGACY_VERCEL_BLOB_OPERATION_TIMEOUT_MS);
  timeout.unref();

  return Object.freeze({
    signal: controller.signal,
    dispose() {
      clearTimeout(timeout);
      removeCallerListener?.();
    },
  });
}

function raceWithAbort<Result>(operation: Promise<Result>, signal: AbortSignal): Promise<Result> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    signal.addEventListener('abort', abort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function mapMetadata<Access extends WorkshopBlobAccess>(
  blob: Extract<ProviderGetResult, { statusCode: 200 }>['blob'],
  access: Access,
): WorkshopBlobMetadata<Access> {
  const common = Object.freeze({
    pathname: blob.pathname,
    url: blob.url,
    contentType: blob.contentType,
    contentDisposition: blob.contentDisposition,
    cacheControl: blob.cacheControl,
    etag: blob.etag,
    size: blob.size,
    uploadedAt: blob.uploadedAt,
  });
  return (access === 'public'
    ? Object.freeze({ ...common, downloadUrl: blob.downloadUrl })
    : common) as WorkshopBlobMetadata<Access>;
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

/** One uncached authenticated GET supplies each object's body and identity. */
async function readLegacyVercelBlob<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: LegacyVercelBlobReadOperations,
  pathname: ServerOwnedBlobPathname,
  options: WorkshopBlobReadOptions | undefined,
): Promise<WorkshopBlobRead<Access> | null> {
  const bodyTimeoutMs = requireBodyTimeout(options?.bodyTimeoutMs);
  const bounded = createBoundedOperation(options?.signal);
  try {
    bounded.signal.throwIfAborted();
    const result = await parseProviderGetResult(await raceWithAbort(operations.get(pathname, {
      access,
      token,
      useCache: false,
      headers: identityEncodingHeaders,
      abortSignal: bounded.signal,
    }), bounded.signal));
    if (result === null || result.statusCode !== 200) return null;
    return Object.freeze({
      stream: monitorBlobStream(
        result.stream,
        result.blob.size,
        options?.signal,
        bodyTimeoutMs,
      ),
      metadata: mapMetadata(result.blob, access),
    });
  } finally {
    bounded.dispose();
  }
}

export function createLegacyVercelRegistryReadinessBlobPort(
  config: LegacyVercelBlobConfig,
  operations: LegacyVercelBlobReadOperations = defaultOperations,
): WorkshopRegistryReadinessBlobPort {
  return Object.freeze({
    environment: config.environment,
    readCurrentPointerFresh: (
      options?: WorkshopBlobReadOptions,
    ) => readLegacyVercelBlob(
      'private',
      config.privateToken,
      operations,
      buildRegistryCurrentBlobPathname(),
      options,
    ),
    readPublicIndexFresh: (
      pathname: ServerOwnedBlobPathname,
      options?: WorkshopBlobReadOptions,
    ) => readLegacyVercelBlob(
      'public',
      config.publicToken,
      operations,
      pathname,
      options,
    ),
  });
}
