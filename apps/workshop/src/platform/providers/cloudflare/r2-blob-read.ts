import 'server-only';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { untilAborted } from '@daoyuan/effect-kit/dom';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import {
  workshopPublicDownloadUrl,
} from '@daoyuan/domain/assets/object-url';
import {
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobMetadata,
  type WorkshopBlobRead,
  type WorkshopBlobReadOptions,
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';

import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProtocolError,
  type WorkshopBlobProtocolReason,
} from '@daoyuan/blob/workshop/server/errors';
import { createWorkshopR2Presigner } from '@daoyuan/blob/workshop/server/r2-presigner';
import type { WorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';

const WORKSHOP_R2_OPERATION_TIMEOUT_MS = 30_000;

export type WorkshopR2Buckets = Readonly<{
  public: R2Bucket;
  private: R2Bucket;
}>;

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Operation aborted', 'AbortError');
}

/**
 * One R2 call under the operation deadline. R2 calls take no signal, so a call
 * past the deadline keeps running in the platform; the caller stops waiting
 * for it.
 */
export function r2Bounded<Result>(operation: () => Promise<Result>): Effect.Effect<Result, unknown> {
  // The provider's rejection stays as raised.
  return portStep(operation).pipe(Effect.timeoutOrElse({
    duration: WORKSHOP_R2_OPERATION_TIMEOUT_MS,
    orElse: () => Effect.fail(new WorkshopBlobOperationTimeoutError()),
  }));
}

/**
 * Runs `operation` while the caller's signal lasts: an aborted caller stops
 * waiting and sees its own reason, or an AbortError.
 */
export function untilCallerAborts<Result>(
  signal: AbortSignal | undefined,
  operation: Effect.Effect<Result, unknown>,
): Effect.Effect<Result, unknown> {
  return untilAborted(operation, signal, abortError);
}

export function cacheControl(access: WorkshopBlobAccess, seconds: number): string {
  return `${access === 'public' ? 'public' : 'private'}, max-age=${seconds}`;
}

function publicObjectUrl(config: WorkshopR2RuntimeConfig, pathname: string): string {
  return new URL(`/${pathname}`, `${config.publicOrigin}/`).toString();
}

function metadataFault(
  object: R2Object,
  expectedPathname: ServerOwnedBlobPathname,
): WorkshopBlobProtocolReason['provider'] | null {
  if (object.key !== expectedPathname) return 'key_mismatch';
  if (!object.httpMetadata?.contentType) return 'content_type_missing';
  if (!Number.isSafeInteger(object.size) || object.size < 0) return 'size_invalid';
  if (!object.etag) return 'etag_missing';
  if (!(object.uploaded instanceof Date) || !Number.isFinite(object.uploaded.getTime())) return 'upload_time_invalid';
  return null;
}

export const mapWorkshopR2Metadata = Effect.fnUntraced(function* <Access extends WorkshopBlobAccess>(
  object: R2Object,
  access: Access,
  config: WorkshopR2RuntimeConfig,
  expectedPathname: ServerOwnedBlobPathname,
) {
  const fault = metadataFault(object, expectedPathname);
  if (fault !== null) return yield* Effect.fail(new WorkshopBlobProtocolError('provider', fault));
  const presigner = createWorkshopR2Presigner(config);
  const url = access === 'public'
    ? publicObjectUrl(config, expectedPathname)
    : presigner.privateObjectUrl(expectedPathname);
  const common = Object.freeze({
    pathname: expectedPathname,
    url,
    contentType: object.httpMetadata!.contentType!,
    contentDisposition: object.httpMetadata?.contentDisposition ?? 'inline',
    cacheControl: object.httpMetadata?.cacheControl ?? cacheControl(access, 0),
    etag: object.etag,
    size: object.size,
    uploadedAt: object.uploaded,
  });
  return (access === 'public'
    ? Object.freeze({ ...common, downloadUrl: workshopPublicDownloadUrl(url) })
    : common) as unknown as WorkshopBlobMetadata<Access>;
});

function monitorBody(
  source: ReadableStream<Uint8Array>,
  expectedBytes: number,
  signal: AbortSignal | undefined,
  bodyTimeoutMs: number | undefined,
  runner: EffectRunner,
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
  let deadline: Fiber.Fiber<void> | undefined;
  let abort: (() => void) | undefined;
  // Every terminal path releases the body deadline and the caller's signal.
  const settle = () => {
    settled = true;
    if (deadline !== undefined) runner.runFork(Fiber.interrupt(deadline));
    deadline = undefined;
    if (signal && abort) signal.removeEventListener('abort', abort);
  };
  // Cancellation is provider cleanup, not part of the caller's body deadline:
  // a stalled cancel algorithm must not hold the failed read open.
  const cancelSource = (reason: unknown) => {
    fork(portStep(() => reader.cancel(reason)).pipe(
      // Provider cleanup for a read that already failed; a stalled or failed cancel must not hold the failure open.
      Effect.ignore,
    ));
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
        deadline = fork(Effect.sleep(bodyTimeoutMs).pipe(Effect.andThen(Effect.sync(() => (
          fail(Object.assign(new WorkshopBlobBodyTimeoutError(bodyTimeoutMs), {
            declaredSizeInBytes: expectedBytes,
            bytesRead: bytes,
          }))
        )))), { runner });
      }
    },
    pull(controller) {
      const accept = (next: ReadableStreamReadResult<Uint8Array>) => {
        if (settled) return;
        if (next.done) {
          settle();
          if (bytes !== expectedBytes) {
            controller.error(Object.assign(new WorkshopBlobProtocolError('provider', 'body_length_mismatch'), {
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
          const error = Object.assign(new WorkshopBlobProtocolError('provider', 'body_length_mismatch'), {
            declaredSizeInBytes: expectedBytes,
            bytesRead: bytes,
          });
          settle();
          controller.error(error);
          cancelSource(error);
          return;
        }
        controller.enqueue(next.value);
      };
      return runPromise(portStep(() => reader.read()).pipe(
        Effect.flatMap((next) => Effect.try({ try: () => accept(next), catch: (error) => error })),
        Effect.catch((error) => Effect.sync(() => {
          if (settled) return;
          settle();
          controller.error(error);
        })),
      ));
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
  runner: EffectRunner = liveRunner,
): Pick<WorkshopBlobStorePort<Access>, 'access' | 'head' | 'get'> {
  return Object.freeze({
    access,
    head(pathname, options) {
      return runPromise(untilCallerAborts(options?.signal, r2Bounded(() => bucket.head(pathname))).pipe(
        Effect.flatMap((object) => (object === null
          ? Effect.succeed(null)
          : mapWorkshopR2Metadata(object, access, config, pathname))),
      ), { runner });
    },
    get(pathname, options) {
      return runPromise(untilCallerAborts(options?.signal, r2Bounded(() => bucket.get(pathname))).pipe(
        Effect.flatMap((object) => (object === null ? Effect.succeed(null) : readObject(object, pathname, options))),
      ), { runner });
    },
  });
  function readObject(
    object: R2ObjectBody,
    pathname: ServerOwnedBlobPathname,
    options: WorkshopBlobReadOptions | undefined,
  ) {
    return mapWorkshopR2Metadata(object, access, config, pathname).pipe(Effect.map((metadata) => Object.freeze({
      metadata,
      stream: monitorBody(
        object.body as ReadableStream<Uint8Array>,
        object.size,
        options?.signal,
        options?.bodyTimeoutMs,
        runner,
      ),
    }) as WorkshopBlobRead<Access>));
  }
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
