import 'server-only';

import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  del as vercelDel,
  get as vercelGet,
  head as vercelHead,
  put as vercelPut,
} from '@vercel/blob';
import {
  handleUpload as vercelHandleUpload,
  type HandleUploadBody,
  type HandleUploadOptions,
} from '@vercel/blob/client';
import { z } from 'zod';

import {
  buildRegistryCurrentBlobPathname,
  WorkshopBlobReadIntegrityError,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobDeleteOptions,
  type WorkshopBlobMetadata,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobRead,
  type WorkshopBlobReadOptions,
  type WorkshopRegistryCurrentPointerStorePort,
  type WorkshopRegistryReadinessBlobPort,
  type WorkshopBlobStorePort,
  type WorkshopBlobWriteResult,
  type WorkshopClientUploadRequest,
  type WorkshopClientUploadResult,
  type WorkshopPrivateBlobStorePort,
} from '@/platform/blob';
import {
  resolveWorkshopRuntimeBlobConfig,
  type WorkshopRuntimeBlobConfig,
} from './runtime-config';

type VercelGet = typeof vercelGet;
type VercelHead = typeof vercelHead;
type VercelPut = typeof vercelPut;
type VercelDelete = typeof vercelDel;
type VercelHandleUpload = typeof vercelHandleUpload;

export type VercelBlobOperations = Readonly<{
  get: VercelGet;
  head: VercelHead;
  put: VercelPut;
  del: VercelDelete;
  handleUpload: VercelHandleUpload;
}>;

const defaultOperations = Object.freeze({
  get: vercelGet,
  head: vercelHead,
  put: vercelPut,
  del: vercelDel,
  handleUpload: vercelHandleUpload,
} satisfies VercelBlobOperations);

const identityEncodingHeaders = Object.freeze({
  'accept-encoding': 'identity',
});

export const WORKSHOP_BLOB_OPERATION_TIMEOUT_MS = 30_000;

const blobPathnameSchema = z.string().min(1).max(1_024).regex(/^[^\u0000\r\n]+$/u);
const uploadTextSchema = z.string().max(4_096);
const contentTypeSchema = z.string().min(1).max(255).regex(
  /^[a-z0-9!#$&^_.+-]+\/(?:[a-z0-9!#$&^_.+-]+|\*)$/iu,
);
const providerUrlSchema = z.url().max(4_096).transform(
  (value) => new URL(value).toString(),
);
const providerTextSchema = z.string().min(1).max(4_096);
const providerBlobIdentitySchema = z.object({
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
const providerHandleUploadResultSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('blob.generate-client-token'),
    clientToken: z.string().min(1).max(16_384),
  }),
  z.object({
    type: z.literal('blob.upload-completed'),
    response: z.literal('ok'),
  }),
]);
const uploadBlobResultSchema = z.strictObject({
  pathname: blobPathnameSchema,
  url: providerUrlSchema,
  downloadUrl: providerUrlSchema,
  contentType: z.string().min(1).max(255),
  contentDisposition: z.string().min(1).max(1_024),
  etag: z.string().min(1).max(1_024),
});
const uploadCompletedPayloadSchema = z.strictObject({
  blob: uploadBlobResultSchema,
  tokenPayload: uploadTextSchema.min(1),
});
const handleUploadBodySchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('blob.generate-client-token'),
    payload: z.strictObject({
      pathname: blobPathnameSchema,
      clientPayload: uploadTextSchema.nullable(),
      multipart: z.boolean(),
    }),
  }),
  z.strictObject({
    type: z.literal('blob.upload-completed'),
    payload: uploadCompletedPayloadSchema,
  }),
]);
const clientUploadPolicySchema = z.strictObject({
  pathname: blobPathnameSchema,
  allowedContentTypes: z.array(contentTypeSchema).min(1).max(16),
  maximumSizeInBytes: z.number().int().positive().safe(),
  validUntil: z.number().int().positive().safe(),
  tokenPayload: uploadTextSchema.min(1),
  callbackUrl: z.url().optional(),
}).superRefine((policy, context) => {
  if (new Set(policy.allowedContentTypes).size !== policy.allowedContentTypes.length) {
    context.addIssue({
      code: 'custom',
      path: ['allowedContentTypes'],
      message: 'Allowed content types must be unique',
    });
  }
});

export class WorkshopBlobProtocolError extends Error {
  readonly code = 'WORKSHOP_BLOB_PROTOCOL_INVALID';

  constructor(readonly boundary: 'request' | 'policy' | 'provider') {
    super(`Workshop Blob ${boundary} is invalid`);
    this.name = 'WorkshopBlobProtocolError';
  }
}

type ProviderHeadResult = z.infer<typeof providerHeadResultSchema>;
type ProviderGetResult = z.infer<typeof providerGetResultSchema>;
type ProviderWriteResult = z.infer<typeof providerBlobIdentitySchema>;

function parseProviderHeadResult(value: unknown): ProviderHeadResult {
  const parsed = providerHeadResultSchema.safeParse(value);
  if (!parsed.success) throw new WorkshopBlobProtocolError('provider');
  return parsed.data;
}

function parseProviderWriteResult(value: unknown): ProviderWriteResult {
  const parsed = providerBlobIdentitySchema.safeParse(value);
  if (!parsed.success) throw new WorkshopBlobProtocolError('provider');
  return parsed.data;
}

function requireRegistryCurrentProviderIdentity<
  Result extends Readonly<{ pathname: string; contentType: string }>,
>(
  result: Result,
  expectedPathname: ServerOwnedBlobPathname,
): Result {
  if (
    result.pathname !== expectedPathname
    || result.contentType !== 'application/json'
  ) {
    throw new WorkshopBlobProtocolError('provider');
  }
  return result;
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

export class WorkshopBlobOperationTimeoutError extends Error {
  readonly code = 'WORKSHOP_BLOB_OPERATION_TIMEOUT';

  constructor() {
    super('Workshop Blob operation timed out');
    this.name = 'WorkshopBlobOperationTimeoutError';
  }
}

export class WorkshopBlobBodyTimeoutError extends Error {
  readonly code = 'WORKSHOP_BLOB_BODY_TIMEOUT';

  constructor(readonly timeoutMs: number) {
    super('Workshop Blob body transfer timed out');
    this.name = 'WorkshopBlobBodyTimeoutError';
  }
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

function createBoundedOperation(signals: readonly (AbortSignal | undefined)[]): BoundedOperation {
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

async function runBounded<Result>(
  signals: readonly (AbortSignal | undefined)[],
  operation: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const bounded = createBoundedOperation(signals);
  try {
    bounded.signal.throwIfAborted();
    return await raceWithAbort(operation(bounded.signal), bounded.signal);
  } finally {
    bounded.dispose();
  }
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

function raceWithAbort<Result>(operation: Promise<Result>, signal: AbortSignal): Promise<Result> {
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

function mapWriteResult<Access extends WorkshopBlobAccess>(
  result: ProviderWriteResult,
  access: Access,
): WorkshopBlobWriteResult<Access> {
  const common = Object.freeze({
    pathname: result.pathname,
    url: result.url,
    contentType: result.contentType,
    contentDisposition: result.contentDisposition,
    etag: result.etag,
  });
  return (access === 'public'
    ? Object.freeze({
        ...common,
        url: result.url,
        downloadUrl: result.downloadUrl,
      })
    : common) as WorkshopBlobWriteResult<Access>;
}

async function headBlob<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobOperations,
  pathname: ServerOwnedBlobPathname,
  options?: WorkshopBlobOperationOptions,
): Promise<WorkshopBlobMetadata<Access> | null> {
  return runBounded([options?.signal], async (signal) => {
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

async function readBlob<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobOperations,
  pathname: ServerOwnedBlobPathname,
  options: WorkshopBlobReadOptions | undefined,
  useCache: boolean,
): Promise<WorkshopBlobRead<Access> | null> {
  const bodyTimeoutMs = requireBodyTimeout(options?.bodyTimeoutMs);
  const bounded = createBoundedOperation([options?.signal]);
  try {
    bounded.signal.throwIfAborted();
    const result = await parseProviderGetResult(await raceWithAbort(operations.get(pathname, {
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

function exactBlobMetadataMatch<Access extends WorkshopBlobAccess>(
  expected: WorkshopBlobMetadata<Access>,
  actual: WorkshopBlobMetadata<Access>,
): boolean {
  return actual.pathname === expected.pathname
    && actual.url === expected.url
    && actual.downloadUrl === expected.downloadUrl
    && actual.contentType === expected.contentType
    && actual.contentDisposition === expected.contentDisposition
    && actual.etag === expected.etag
    && actual.size === expected.size;
}

async function rejectProviderBlobRead(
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

async function readBlobWithAuthoritativeMetadata<
  Access extends WorkshopBlobAccess,
>(
  access: Access,
  token: string,
  operations: VercelBlobOperations,
  pathname: ServerOwnedBlobPathname,
  options?: WorkshopBlobReadOptions,
): Promise<WorkshopBlobRead<Access> | null> {
  const metadata = await headBlob(
    access,
    token,
    operations,
    pathname,
    options,
  );
  if (metadata === null) return null;

  const blob = await readBlob(
    access,
    token,
    operations,
    pathname,
    options,
    false,
  );
  if (
    blob === null
    || !exactBlobMetadataMatch(metadata, blob.metadata)
  ) {
    if (blob !== null) return rejectProviderBlobRead(blob);
    throw new WorkshopBlobProtocolError('provider');
  }
  return Object.freeze({
    stream: blob.stream,
    metadata: Object.freeze({
      ...blob.metadata,
      uploadedAt: metadata.uploadedAt,
    }) as WorkshopBlobMetadata<Access>,
  });
}

function createStore<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobOperations,
): WorkshopBlobStorePort<Access> {
  const useCache = access === 'public';
  return Object.freeze({
    access,
    get: (pathname: ServerOwnedBlobPathname, options?: WorkshopBlobReadOptions) => readBlob(
      access,
      token,
      operations,
      pathname,
      options,
      useCache,
    ),
    head: (
      pathname: ServerOwnedBlobPathname,
      options?: WorkshopBlobOperationOptions,
    ) => headBlob(access, token, operations, pathname, options),
    async put(input: PutWorkshopBlobInput) {
      return runBounded([input.signal], async (signal) => mapWriteResult(
        parseProviderWriteResult(await operations.put(input.pathname, input.body, {
          access,
          token,
          addRandomSuffix: false,
          allowOverwrite: false,
          cacheControlMaxAge: input.cacheControlMaxAge,
          contentType: input.contentType,
          maximumSizeInBytes: input.maximumSizeInBytes,
          abortSignal: signal,
        })),
        access,
      ));
    },
    async delete(pathname: ServerOwnedBlobPathname, options?: WorkshopBlobDeleteOptions) {
      await runBounded([options?.signal], async (signal) => {
        await operations.del(pathname, {
          token,
          abortSignal: signal,
          ifMatch: options?.ifMatch,
        });
      });
    },
  });
}

export function createVercelRegistryCurrentPointerStore(
  config: WorkshopRuntimeBlobConfig = resolveWorkshopRuntimeBlobConfig(),
  operations: VercelBlobOperations = defaultOperations,
): WorkshopRegistryCurrentPointerStorePort {
  const pathname = buildRegistryCurrentBlobPathname();
  const readFresh: WorkshopRegistryCurrentPointerStorePort['readFresh'] = async (options) => {
    const blob = await readBlob(
      'private',
      config.privateToken,
      operations,
      pathname,
      options,
      false,
    );
    if (
      blob === null
      || (
        blob.metadata.pathname === pathname
        && blob.metadata.contentType === 'application/json'
      )
    ) return blob;

    return rejectProviderBlobRead(blob);
  };

  return Object.freeze({
    readFresh,
    async createIfAbsent(input) {
      try {
        const blob = await runBounded([input.signal], async (signal) => mapWriteResult(
          requireRegistryCurrentProviderIdentity(
            parseProviderWriteResult(await operations.put(pathname, input.body, {
              access: 'private',
              token: config.privateToken,
              addRandomSuffix: false,
              allowOverwrite: false,
              cacheControlMaxAge: input.cacheControlMaxAge,
              contentType: input.contentType,
              maximumSizeInBytes: input.maximumSizeInBytes,
              abortSignal: signal,
            })),
            pathname,
          ),
          'private',
        ));
        return Object.freeze({ status: 'created' as const, blob });
      } catch (writeError) {
        try {
          const current = await readFresh({ signal: input.signal });
          if (current === null) throw writeError;
          try {
            await current.stream.cancel(writeError);
          } catch {
            // A confirmed current object is still a conflict if stream cleanup fails.
          }
          return Object.freeze({ status: 'conflict' as const });
        } catch {
          // Preserve the original write failure when reconciliation cannot prove a conflict.
          throw writeError;
        }
      }
    },
    async compareAndSwap(input) {
      if (!providerTextSchema.safeParse(input.expectedEtag).success) {
        throw new WorkshopBlobProtocolError('request');
      }
      try {
        const blob = await runBounded([input.signal], async (signal) => mapWriteResult(
          requireRegistryCurrentProviderIdentity(
            parseProviderWriteResult(await operations.put(pathname, input.body, {
              access: 'private',
              token: config.privateToken,
              addRandomSuffix: false,
              allowOverwrite: true,
              ifMatch: input.expectedEtag,
              cacheControlMaxAge: input.cacheControlMaxAge,
              contentType: input.contentType,
              maximumSizeInBytes: input.maximumSizeInBytes,
              abortSignal: signal,
            })),
            pathname,
          ),
          'private',
        ));
        return Object.freeze({ status: 'swapped' as const, blob });
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError) {
          return Object.freeze({ status: 'conflict' as const });
        }
        throw error;
      }
    },
  });
}

function asHandleUploadBody(body: unknown): HandleUploadBody {
  const parsed = handleUploadBodySchema.safeParse(body);
  if (!parsed.success) throw new WorkshopBlobProtocolError('request');
  // Vercel signs JSON.stringify(rawBody), so parsing must validate without rebuilding key order.
  return body as HandleUploadBody;
}

function parseClientUploadPolicy(input: unknown) {
  const parsed = clientUploadPolicySchema.safeParse(input);
  if (!parsed.success || parsed.data.validUntil <= Date.now()) {
    throw new WorkshopBlobProtocolError('policy');
  }
  return parsed.data;
}

function parseVerifiedUploadCompletion(input: unknown) {
  const parsed = uploadCompletedPayloadSchema.safeParse(input);
  if (!parsed.success) throw new WorkshopBlobProtocolError('request');
  return parsed.data;
}

function createPrivateStore(
  token: string,
  operations: VercelBlobOperations,
): WorkshopPrivateBlobStorePort {
  const store = createStore('private', token, operations);
  return Object.freeze({
    ...store,
    access: 'private' as const,
    async handleUpload(input: WorkshopClientUploadRequest): Promise<WorkshopClientUploadResult> {
      return runBounded(
        [input.signal, input.request.signal],
        async (signal) => {
          const context = Object.freeze({ signal });
          const options: HandleUploadOptions = {
            request: input.request,
            body: asHandleUploadBody(input.body),
            token,
            async onBeforeGenerateToken(pathname, clientPayload, multipart) {
              signal.throwIfAborted();
              const policy = parseClientUploadPolicy(await raceWithAbort(
                input.authorize(pathname, clientPayload, multipart, context),
                signal,
              ));
              if (policy.pathname !== pathname) {
                throw new WorkshopBlobProtocolError('policy');
              }
              return {
                allowedContentTypes: [...policy.allowedContentTypes],
                maximumSizeInBytes: policy.maximumSizeInBytes,
                validUntil: policy.validUntil,
                tokenPayload: policy.tokenPayload,
                callbackUrl: policy.callbackUrl,
                addRandomSuffix: false,
                allowOverwrite: false,
              };
            },
            async onUploadCompleted(result) {
              signal.throwIfAborted();
              const completion = parseVerifiedUploadCompletion(result);
              await raceWithAbort(input.completed({
                blob: mapWriteResult(completion.blob, 'private'),
                tokenPayload: completion.tokenPayload,
              }, context), signal);
            },
          };
          const result = await raceWithAbort(operations.handleUpload(options), signal);
          const parsed = providerHandleUploadResultSchema.safeParse(result);
          if (!parsed.success) throw new WorkshopBlobProtocolError('provider');
          return parsed.data;
        },
      );
    },
  });
}

/**
 * Production readiness binds control-plane metadata to the bytes read with the
 * same credentials. Vercel Blob `get()` may synthesize `uploadedAt` when an
 * object response omits Last-Modified, so operator chronology must use `head()`
 * while exact metadata equality prevents a head/get race.
 */
export function createVercelRegistryReadinessBlobPort(
  config: WorkshopRuntimeBlobConfig = resolveWorkshopRuntimeBlobConfig(),
  operations: VercelBlobOperations = defaultOperations,
): WorkshopRegistryReadinessBlobPort {
  return Object.freeze({
    environment: config.environment,
    readCurrentPointerFresh: (
      options?: WorkshopBlobReadOptions,
    ) => readBlobWithAuthoritativeMetadata(
      'private',
      config.privateToken,
      operations,
      buildRegistryCurrentBlobPathname(),
      options,
    ),
    readPublicIndexFresh: (
      pathname: ServerOwnedBlobPathname,
      options?: WorkshopBlobReadOptions,
    ) => readBlobWithAuthoritativeMetadata(
      'public',
      config.publicToken,
      operations,
      pathname,
      options,
    ),
  });
}

export function createVercelBlobPlatform(
  config: WorkshopRuntimeBlobConfig = resolveWorkshopRuntimeBlobConfig(),
  operations: VercelBlobOperations = defaultOperations,
): WorkshopBlobPlatformPort {
  return Object.freeze({
    environment: config.environment,
    publicStore: createStore('public', config.publicToken, operations),
    privateStore: createPrivateStore(config.privateToken, operations),
  });
}
