import 'server-only';

import * as Effect from 'effect/Effect';

import {
  buildRegistryCurrentBlobPathname,
  normalizeWorkshopBlobEtag,
  sameWorkshopBlobEtag,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobReadOptions,
  type WorkshopBlobStorePort,
  type WorkshopBlobWriteResult,
  type WorkshopRegistryCurrentPointerStorePort,
  type WorkshopRegistryPointerWrite,
  type WorkshopRegistryReadinessBlobPort,
} from '@daoyuan/blob/workshop';
import {
  WorkshopBlobPreconditionFailedError,
  WorkshopBlobProtocolError,
} from '@daoyuan/blob/workshop/server/errors';
import {
  cacheControl,
  createWorkshopR2ReadStore,
  mapWorkshopR2Metadata,
  r2Bounded,
  untilCallerAborts,
  type WorkshopR2Buckets,
} from './r2-blob-read';
import type { WorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

function bodySize(body: WorkshopBlobBody): number {
  if (typeof body === 'string') return new TextEncoder().encode(body).byteLength;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  return body.byteLength;
}

/** A write outside its own contract is the caller's bug, a defect that no step retries. */
function admitWrite(input: PutWorkshopBlobInput): Effect.Effect<void, unknown> {
  const size = bodySize(input.body);
  if (
    !Number.isSafeInteger(input.maximumSizeInBytes)
    || input.maximumSizeInBytes <= 0
    || size <= 0
    || size > input.maximumSizeInBytes
  ) {
    return Effect.die(new WorkshopBlobProtocolError('request', 'write_size_invalid'));
  }
  if (
    input.expectedSha256 !== undefined
    && !/^[0-9a-f]{64}$/u.test(input.expectedSha256)
  ) {
    return Effect.die(new WorkshopBlobProtocolError('request', 'digest_malformed'));
  }
  return input.signal?.aborted ? Effect.fail(input.signal.reason) : Effect.void;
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

function verifySha256(object: R2Object, expectedSha256: string): Effect.Effect<string, WorkshopBlobProtocolError> {
  const value = (object.checksums as Readonly<{ sha256?: unknown }>).sha256;
  if (!(value instanceof ArrayBuffer) || value.byteLength !== 32) {
    return Effect.fail(new WorkshopBlobProtocolError('provider', 'checksum_missing'));
  }
  const actual = Array.from(new Uint8Array(value), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
  return actual === expectedSha256
    ? Effect.succeed(actual)
    : Effect.fail(new WorkshopBlobProtocolError('provider', 'checksum_mismatch'));
}

function createStore<Access extends WorkshopBlobAccess>(
  access: Access,
  bucket: R2Bucket,
  config: WorkshopR2RuntimeConfig,
  runner: EffectRunner,
): WorkshopBlobStorePort<Access> {
  const readStore = createWorkshopR2ReadStore(access, bucket, config, runner);
  const store: WorkshopBlobStorePort<Access> = Object.freeze({
    ...readStore,
    put(input) {
      return runPromise(Effect.gen(function* () {
        yield* admitWrite(input);
        const put = () => bucket.put(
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
        );
        const object = yield* (input.waitForCompletion
          ? portStep(put)
          : untilCallerAborts(input.signal, r2Bounded(put)));
        if (object === null) return yield* Effect.fail(new WorkshopBlobPreconditionFailedError());
        const verifiedSha256 = input.expectedSha256 === undefined
          ? undefined
          : yield* verifySha256(object, input.expectedSha256);
        return mapWrite(
          yield* mapWorkshopR2Metadata(object, access, config, input.pathname),
          verifiedSha256,
        );
      }), { runner });
    },
    delete(pathname, options) {
      return runPromise(Effect.gen(function* () {
        if (options?.ifMatch !== undefined) {
          const { ifMatch } = options;
          const current = yield* untilCallerAborts(options.signal, r2Bounded(() => bucket.head(pathname)));
          if (current === null) return;
          if (!sameWorkshopBlobEtag(current.etag, ifMatch)) {
            return yield* Effect.fail(new WorkshopBlobPreconditionFailedError());
          }
        }
        if (options?.waitForCompletion) {
          if (options.signal?.aborted) return yield* Effect.fail(options.signal.reason);
          yield* portStep(() => bucket.delete(pathname));
        } else {
          yield* untilCallerAborts(options?.signal, r2Bounded(() => bucket.delete(pathname)));
        }
      }), { runner });
    },
  });
  return store;
}

const putPointer = Effect.fn('workshop.r2-blob.put-pointer')(function* (
  bucket: R2Bucket,
  config: WorkshopR2RuntimeConfig,
  input: WorkshopRegistryPointerWrite,
  expectedEtag: string | null,
) {
  const pathname = buildRegistryCurrentBlobPathname();
  yield* admitWrite({ ...input, pathname });
  const object = yield* portStep(() => bucket.put(
    pathname,
    input.body,
    {
      onlyIf: expectedEtag === null
        ? { etagDoesNotMatch: '*' }
        : { etagMatches: normalizeWorkshopBlobEtag(expectedEtag) },
      httpMetadata: {
        contentType: input.contentType,
        contentDisposition: 'inline',
        cacheControl: cacheControl('private', input.cacheControlMaxAge),
      },
    },
  ));
  return object === null
    ? null
    : mapWrite(yield* mapWorkshopR2Metadata(object, 'private', config, pathname));
});

export function createWorkshopR2RegistryCurrentPointerStore(
  config: WorkshopR2RuntimeConfig,
  privateBucket: R2Bucket,
): WorkshopRegistryCurrentPointerStorePort {
  const pathname = buildRegistryCurrentBlobPathname();
  const privateStore = createStore('private', privateBucket, config, liveRunner);
  return Object.freeze({
    readFresh: (options?: WorkshopBlobReadOptions) => privateStore.get(pathname, options),
    createIfAbsent(input) {
      return runPromise(putPointer(privateBucket, config, input, null).pipe(Effect.map((blob) => (blob === null
        ? Object.freeze({ status: 'conflict' as const })
        : Object.freeze({ status: 'created' as const, blob })))));
    },
    compareAndSwap(input) {
      return runPromise(putPointer(privateBucket, config, input, input.expectedEtag).pipe(Effect.map((blob) => (blob === null
        ? Object.freeze({ status: 'conflict' as const })
        : Object.freeze({ status: 'swapped' as const, blob })))));
    },
  });
}

/** `runner` runs the R2 deadlines; tests pass one with a virtual clock. */
export function createWorkshopR2BlobPlatform(
  config: WorkshopR2RuntimeConfig,
  buckets: WorkshopR2Buckets,
  { runner = liveRunner }: Readonly<{ runner?: EffectRunner }> = {},
): WorkshopBlobPlatformPort {
  const publicStore = createStore('public', buckets.public, config, runner);
  const privateStore = createStore('private', buckets.private, config, runner);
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
