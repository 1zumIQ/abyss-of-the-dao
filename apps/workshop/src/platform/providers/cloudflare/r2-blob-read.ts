import 'server-only';

import {
  workshopPublicDownloadUrl,
} from '@daoyuan/domain/assets/object-url';
import {
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobMetadata,
  type WorkshopBlobRead,
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';

import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProtocolError,
} from '@daoyuan/blob/workshop/server/errors';
import { createWorkshopR2Presigner } from '@daoyuan/blob/workshop/server/r2-presigner';
import type { WorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';

const WORKSHOP_R2_OPERATION_TIMEOUT_MS = 30_000;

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

export async function runWorkshopR2Bounded<Result>(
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

function cacheControl(access: WorkshopBlobAccess, seconds: number): string {
  return `${access === 'public' ? 'public' : 'private'}, max-age=${seconds}`;
}

function publicObjectUrl(config: WorkshopR2RuntimeConfig, pathname: string): string {
  return new URL(`/${pathname}`, `${config.publicOrigin}/`).toString();
}

export function mapWorkshopR2Metadata<Access extends WorkshopBlobAccess>(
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
    ? Object.freeze({ ...common, downloadUrl: workshopPublicDownloadUrl(url) })
    : common) as unknown as WorkshopBlobMetadata<Access>;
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
  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  // Every terminal path releases the body deadline and the caller's signal.
  const settle = () => {
    settled = true;
    if (timeout !== undefined) clearTimeout(timeout);
    if (signal && abort) signal.removeEventListener('abort', abort);
  };
  // Cancellation is provider cleanup, not part of the caller's body deadline:
  // a stalled cancel algorithm must not hold the failed read open.
  const cancelSource = (reason: unknown) => {
    void reader.cancel(reason).catch(() => undefined);
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = (error: Error) => {
        if (settled) return;
        settle();
        controller.error(error);
        cancelSource(error);
      };
      if (signal?.aborted) {
        fail(abortError(signal));
        return;
      }
      if (signal) {
        abort = () => fail(abortError(signal));
        signal.addEventListener('abort', abort, { once: true });
      }
      if (bodyTimeoutMs !== undefined) {
        timeout = timeoutHandle(
          () => fail(Object.assign(new WorkshopBlobBodyTimeoutError(bodyTimeoutMs), {
            declaredSizeInBytes: expectedBytes,
            bytesRead: bytes,
          })),
          bodyTimeoutMs,
        );
      }
    },
    async pull(controller) {
      try {
        const next = await reader.read();
        if (settled) return;
        if (next.done) {
          settle();
          if (bytes !== expectedBytes) {
            controller.error(Object.assign(new WorkshopBlobProtocolError('provider'), {
              declaredSizeInBytes: expectedBytes,
              bytesRead: bytes,
            }));
          } else {
            controller.close();
          }
          reader.releaseLock();
          return;
        }
        bytes += next.value.byteLength;
        if (bytes > expectedBytes) {
          const error = Object.assign(new WorkshopBlobProtocolError('provider'), {
            declaredSizeInBytes: expectedBytes,
            bytesRead: bytes,
          });
          settle();
          controller.error(error);
          cancelSource(error);
          return;
        }
        controller.enqueue(next.value);
      } catch (error) {
        if (settled) return;
        settle();
        controller.error(error);
      }
    },
    cancel(reason) {
      settle();
      cancelSource(reason);
    },
  });
}

export function createWorkshopR2ReadStore<Access extends WorkshopBlobAccess>(
  access: Access,
  bucket: R2Bucket,
  config: WorkshopR2RuntimeConfig,
): Pick<WorkshopBlobStorePort<Access>, 'access' | 'head' | 'get'> {
  return Object.freeze({
    access,
    async head(pathname, options) {
      const object = await runWorkshopR2Bounded(
        options?.signal,
        () => bucket.head(pathname),
      );
      return object === null
        ? null
        : mapWorkshopR2Metadata(object, access, config, pathname);
    },
    async get(pathname, options) {
      const object = await runWorkshopR2Bounded(
        options?.signal,
        () => bucket.get(pathname),
      );
      if (object === null) return null;
      const metadata = mapWorkshopR2Metadata(object, access, config, pathname);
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
  });
}

export function createWorkshopR2BlobReadPlatform(
  config: WorkshopR2RuntimeConfig,
  buckets: WorkshopR2Buckets,
): WorkshopBlobReadPlatformPort {
  const publicStore = createWorkshopR2ReadStore('public', buckets.public, config);
  const privateStore = createWorkshopR2ReadStore('private', buckets.private, config);
  return Object.freeze({
    environment: config.environment,
    publicStore: Object.freeze({ access: publicStore.access, get: publicStore.get }),
    privateStore: Object.freeze({ access: privateStore.access, get: privateStore.get }),
  });
}
