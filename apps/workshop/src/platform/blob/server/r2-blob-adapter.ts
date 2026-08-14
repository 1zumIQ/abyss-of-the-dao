import 'server-only';

import {
  buildRegistryCurrentBlobPathname,
  workshopPublicDownloadUrl,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobRead,
  type WorkshopBlobReadOptions,
  type WorkshopBlobStorePort,
  type WorkshopBlobWriteResult,
  type WorkshopPrivateBlobStorePort,
  type WorkshopRegistryCurrentPointerStorePort,
  type WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobPreconditionFailedError,
  WorkshopBlobProtocolError,
} from './errors';
import { createWorkshopR2ClientUploadHandler } from './r2-client-upload';
import { createWorkshopR2Presigner } from './r2-presigner';
import type { WorkshopR2RuntimeConfig } from './r2-runtime-config';

export const WORKSHOP_R2_OPERATION_TIMEOUT_MS = 30_000;

export type WorkshopR2Buckets = Readonly<{
  public: R2Bucket;
  private: R2Bucket;
}>;

function timeoutHandle(callback: () => void, milliseconds: number) {
  const handle = setTimeout(callback, milliseconds);
  if (typeof handle === 'object' && 'unref' in handle) handle.unref();
  return handle;
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

async function runBounded<Result>(
  signal: AbortSignal | undefined,
  operation: () => Promise<Result>,
): Promise<Result> {
  if (signal?.aborted) throw abortError(signal);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const boundary = new Promise<never>((_, reject) => {
    timeout = timeoutHandle(
      () => reject(new WorkshopBlobOperationTimeoutError()),
      WORKSHOP_R2_OPERATION_TIMEOUT_MS,
    );
    if (signal) {
      abort = () => reject(abortError(signal));
      signal.addEventListener('abort', abort, { once: true });
    }
  });
  try {
    return await Promise.race([operation(), boundary]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
    if (signal && abort) signal.removeEventListener('abort', abort);
  }
}

function bodySize(body: WorkshopBlobBody): number {
  if (typeof body === 'string') return new TextEncoder().encode(body).byteLength;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  return body.byteLength;
}

function requireWriteSize(input: PutWorkshopBlobInput): void {
  const size = bodySize(input.body);
  if (
    !Number.isSafeInteger(input.maximumSizeInBytes)
    || input.maximumSizeInBytes <= 0
    || size <= 0
    || size > input.maximumSizeInBytes
  ) {
    throw new WorkshopBlobProtocolError('request');
  }
  if (
    input.expectedSha256 !== undefined
    && !/^[0-9a-f]{64}$/u.test(input.expectedSha256)
  ) {
    throw new WorkshopBlobProtocolError('request');
  }
}

function cacheControl(access: WorkshopBlobAccess, seconds: number): string {
  return `${access === 'public' ? 'public' : 'private'}, max-age=${seconds}`;
}

function publicObjectUrl(config: WorkshopR2RuntimeConfig, pathname: string): string {
  return new URL(`/${pathname}`, `${config.publicOrigin}/`).toString();
}

function mapMetadata<Access extends WorkshopBlobAccess>(
  object: R2Object,
  access: Access,
  config: WorkshopR2RuntimeConfig,
  expectedPathname: ServerOwnedBlobPathname,
): WorkshopBlobMetadata<Access> {
  const contentType = object.httpMetadata?.contentType;
  if (
    object.key !== expectedPathname
    || typeof contentType !== 'string'
    || contentType.length === 0
    || !Number.isSafeInteger(object.size)
    || object.size < 0
    || typeof object.etag !== 'string'
    || object.etag.length === 0
    || !(object.uploaded instanceof Date)
    || !Number.isFinite(object.uploaded.getTime())
  ) {
    throw new WorkshopBlobProtocolError('provider');
  }
  const presigner = createWorkshopR2Presigner(config);
  const url = access === 'public'
    ? publicObjectUrl(config, expectedPathname)
    : presigner.privateObjectUrl(expectedPathname);
  const common = Object.freeze({
    pathname: expectedPathname,
    url,
    contentType,
    contentDisposition: object.httpMetadata?.contentDisposition ?? 'inline',
    cacheControl: object.httpMetadata?.cacheControl ?? cacheControl(access, 0),
    etag: object.etag,
    size: object.size,
    uploadedAt: object.uploaded,
  });
  return (access === 'public'
    ? Object.freeze({
        ...common,
        downloadUrl: workshopPublicDownloadUrl(url),
      })
    : common) as unknown as WorkshopBlobMetadata<Access>;
}

function mapWrite<Access extends WorkshopBlobAccess>(
  metadata: WorkshopBlobMetadata<Access>,
  verifiedSha256?: string,
): WorkshopBlobWriteResult<Access> {
  const common = Object.freeze({
    pathname: metadata.pathname,
    url: metadata.url,
    contentType: metadata.contentType,
    contentDisposition: metadata.contentDisposition,
    etag: metadata.etag,
    ...(verifiedSha256 === undefined ? {} : { verifiedSha256 }),
  });
  return (metadata.downloadUrl === undefined
    ? common
    : Object.freeze({
        ...common,
        downloadUrl: metadata.downloadUrl,
      })) as WorkshopBlobWriteResult<Access>;
}

function requireVerifiedSha256(object: R2Object, expectedSha256: string): string {
  const value = (object.checksums as Readonly<{ sha256?: unknown }>).sha256;
  if (!(value instanceof ArrayBuffer) || value.byteLength !== 32) {
    throw new WorkshopBlobProtocolError('provider');
  }
  const actual = Array.from(new Uint8Array(value), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
  if (actual !== expectedSha256) {
    throw new WorkshopBlobProtocolError('provider');
  }
  return actual;
}

function monitorBody(
  source: ReadableStream<Uint8Array>,
  expectedBytes: number,
  signal: AbortSignal | undefined,
  bodyTimeoutMs: number | undefined,
): ReadableStream<Uint8Array> {
  if (
    bodyTimeoutMs !== undefined
    && (!Number.isSafeInteger(bodyTimeoutMs) || bodyTimeoutMs <= 0)
  ) {
    throw new RangeError('bodyTimeoutMs must be a positive safe integer');
  }
  const reader = source.getReader();
  let bytes = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = (error: Error) => {
        controller.error(error);
        void reader.cancel(error);
      };
      if (signal?.aborted) fail(abortError(signal));
      else if (signal) {
        signal.addEventListener('abort', () => fail(abortError(signal)), { once: true });
      }
      if (bodyTimeoutMs !== undefined) {
        timeout = timeoutHandle(
          () => fail(new WorkshopBlobBodyTimeoutError(bodyTimeoutMs)),
          bodyTimeoutMs,
        );
      }
    },
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          if (bytes !== expectedBytes) {
            controller.error(new WorkshopBlobProtocolError('provider'));
          } else {
            controller.close();
          }
          if (timeout !== undefined) clearTimeout(timeout);
          reader.releaseLock();
          return;
        }
        bytes += next.value.byteLength;
        if (bytes > expectedBytes) {
          const error = new WorkshopBlobProtocolError('provider');
          controller.error(error);
          await reader.cancel(error);
          return;
        }
        controller.enqueue(next.value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) {
      if (timeout !== undefined) clearTimeout(timeout);
      await reader.cancel(reason);
    },
  });
}

function createStore<Access extends WorkshopBlobAccess>(
  access: Access,
  bucket: R2Bucket,
  config: WorkshopR2RuntimeConfig,
): WorkshopBlobStorePort<Access> {
  const store: WorkshopBlobStorePort<Access> = Object.freeze({
    access,
    async head(pathname, options) {
      const object = await runBounded(options?.signal, () => bucket.head(pathname));
      return object === null ? null : mapMetadata(object, access, config, pathname);
    },
    async get(pathname, options) {
      const object = await runBounded(options?.signal, () => bucket.get(pathname));
      if (object === null) return null;
      const metadata = mapMetadata(object, access, config, pathname);
      return Object.freeze({
        metadata,
        stream: monitorBody(
          object.body as ReadableStream<Uint8Array>,
          object.size,
          options?.signal,
          options?.bodyTimeoutMs,
        ),
      }) as WorkshopBlobRead<Access>;
    },
    async put(input) {
      requireWriteSize(input);
      const object = await runBounded(input.signal, () => bucket.put(
        input.pathname,
        input.body,
        {
          onlyIf: { etagDoesNotMatch: '*' },
          ...(input.expectedSha256 === undefined
            ? {}
            : { sha256: input.expectedSha256 }),
          httpMetadata: {
            contentType: input.contentType,
            contentDisposition: 'inline',
            cacheControl: cacheControl(access, input.cacheControlMaxAge),
          },
        },
      ));
      if (object === null) throw new WorkshopBlobPreconditionFailedError();
      const verifiedSha256 = input.expectedSha256 === undefined
        ? undefined
        : requireVerifiedSha256(object, input.expectedSha256);
      return mapWrite(
        mapMetadata(object, access, config, input.pathname),
        verifiedSha256,
      );
    },
    async delete(pathname, options) {
      if (options?.ifMatch !== undefined) {
        const current = await runBounded(options.signal, () => bucket.head(pathname));
        if (current === null) return;
        if (current.etag !== options.ifMatch.replace(/^"|"$/gu, '')) {
          throw new WorkshopBlobPreconditionFailedError();
        }
      }
      await runBounded(options?.signal, () => bucket.delete(pathname));
    },
  });
  return store;
}

async function putPointer(
  bucket: R2Bucket,
  config: WorkshopR2RuntimeConfig,
  input: Readonly<{
    body: Exclude<WorkshopBlobBody, Blob>;
    contentType: 'application/json';
    cacheControlMaxAge: number;
    maximumSizeInBytes: number;
    expectedEtag?: string;
    signal?: AbortSignal;
  }>,
) {
  const pathname = buildRegistryCurrentBlobPathname();
  requireWriteSize({ ...input, pathname });
  const object = await runBounded(input.signal, () => bucket.put(
    pathname,
    input.body,
    {
      onlyIf: input.expectedEtag === undefined
        ? { etagDoesNotMatch: '*' }
        : { etagMatches: input.expectedEtag.replace(/^"|"$/gu, '') },
      httpMetadata: {
        contentType: input.contentType,
        contentDisposition: 'inline',
        cacheControl: cacheControl('private', input.cacheControlMaxAge),
      },
    },
  ));
  return object === null
    ? null
    : mapWrite(mapMetadata(object, 'private', config, pathname));
}

export function createWorkshopR2RegistryCurrentPointerStore(
  config: WorkshopR2RuntimeConfig,
  privateBucket: R2Bucket,
): WorkshopRegistryCurrentPointerStorePort {
  const pathname = buildRegistryCurrentBlobPathname();
  const privateStore = createStore('private', privateBucket, config);
  return Object.freeze({
    readFresh: (options?: WorkshopBlobReadOptions) => privateStore.get(pathname, options),
    async createIfAbsent(input) {
      const blob = await putPointer(privateBucket, config, input);
      return blob === null
        ? Object.freeze({ status: 'conflict' as const })
        : Object.freeze({ status: 'created' as const, blob });
    },
    async compareAndSwap(input) {
      const blob = await putPointer(privateBucket, config, input);
      return blob === null
        ? Object.freeze({ status: 'conflict' as const })
        : Object.freeze({ status: 'swapped' as const, blob });
    },
  });
}

export function createWorkshopR2BlobPlatform(
  config: WorkshopR2RuntimeConfig,
  buckets: WorkshopR2Buckets,
): WorkshopBlobPlatformPort {
  const publicStore = createStore('public', buckets.public, config);
  const privateBase = createStore('private', buckets.private, config);
  const handleUpload = createWorkshopR2ClientUploadHandler({
    config,
    head: (pathname) => privateBase.head(pathname as ServerOwnedBlobPathname),
  });
  const privateStore: WorkshopPrivateBlobStorePort = Object.freeze({
    ...privateBase,
    access: 'private',
    async issueUploadGrant(input) {
      const result = await handleUpload({
        request: input.request,
        body: {
          type: 'blob.generate-client-token',
          payload: {
            pathname: input.uploadPolicy.pathname,
            clientPayload: input.uploadPolicy.tokenPayload,
            multipart: false,
            contentType: input.contentType,
          },
        },
        async authorize(pathname, clientPayload, multipart) {
          if (
            multipart
            || pathname !== input.uploadPolicy.pathname
            || clientPayload !== input.uploadPolicy.tokenPayload
          ) {
            throw new WorkshopBlobProtocolError('request');
          }
          return input.uploadPolicy;
        },
        async completed() {
          throw new WorkshopBlobProtocolError('request');
        },
        signal: input.signal,
      });
      if (result.type !== 'blob.generate-client-token') {
        throw new WorkshopBlobProtocolError('provider');
      }
      return result;
    },
    handleUpload,
  });
  return Object.freeze({
    environment: config.environment,
    publicStore,
    privateStore,
  });
}

export function createWorkshopR2RegistryReadinessBlobPort(
  config: WorkshopR2RuntimeConfig,
  buckets: WorkshopR2Buckets,
): WorkshopRegistryReadinessBlobPort {
  const platform = createWorkshopR2BlobPlatform(config, buckets);
  const pointer = createWorkshopR2RegistryCurrentPointerStore(config, buckets.private);
  return Object.freeze({
    environment: config.environment,
    readCurrentPointerFresh: pointer.readFresh,
    readPublicIndexFresh: (
      pathname: ServerOwnedBlobPathname,
      options?: WorkshopBlobReadOptions,
    ) => platform.publicStore.get(pathname, options),
  });
}
