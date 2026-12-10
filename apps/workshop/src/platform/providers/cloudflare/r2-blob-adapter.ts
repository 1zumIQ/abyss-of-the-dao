import 'server-only';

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
  type WorkshopRegistryReadinessBlobPort,
} from '@daoyuan/blob/workshop';
import {
  WorkshopBlobPreconditionFailedError,
  WorkshopBlobProtocolError,
} from '@daoyuan/blob/workshop/server/errors';
import {
  createWorkshopR2ReadStore,
  mapWorkshopR2Metadata,
  runWorkshopR2Bounded,
  type WorkshopR2Buckets,
} from './r2-blob-read';
import type { WorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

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

function createStore<Access extends WorkshopBlobAccess>(
  access: Access,
  bucket: R2Bucket,
  config: WorkshopR2RuntimeConfig,
  runner: EffectRunner,
): WorkshopBlobStorePort<Access> {
  const readStore = createWorkshopR2ReadStore(access, bucket, config, runner);
  const store: WorkshopBlobStorePort<Access> = Object.freeze({
    ...readStore,
    async put(input) {
      requireWriteSize(input);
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
      input.signal?.throwIfAborted();
      const object = input.waitForCompletion
        ? await put()
        : await runWorkshopR2Bounded(input.signal, put, runner);
      if (object === null) throw new WorkshopBlobPreconditionFailedError();
      const verifiedSha256 = input.expectedSha256 === undefined
        ? undefined
        : requireVerifiedSha256(object, input.expectedSha256);
      return mapWrite(
        mapWorkshopR2Metadata(object, access, config, input.pathname),
        verifiedSha256,
      );
    },
    async delete(pathname, options) {
      if (options?.ifMatch !== undefined) {
        const current = await runWorkshopR2Bounded(options.signal, () => bucket.head(pathname), runner);
        if (current === null) return;
        if (!sameWorkshopBlobEtag(current.etag, options.ifMatch)) {
          throw new WorkshopBlobPreconditionFailedError();
        }
      }
      if (options?.waitForCompletion) {
        options.signal?.throwIfAborted();
        await bucket.delete(pathname);
      } else {
        await runWorkshopR2Bounded(options?.signal, () => bucket.delete(pathname), runner);
      }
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
  input.signal?.throwIfAborted();
  const object = await bucket.put(
    pathname,
    input.body,
    {
      onlyIf: input.expectedEtag === undefined
        ? { etagDoesNotMatch: '*' }
        : { etagMatches: normalizeWorkshopBlobEtag(input.expectedEtag) },
      httpMetadata: {
        contentType: input.contentType,
        contentDisposition: 'inline',
        cacheControl: cacheControl('private', input.cacheControlMaxAge),
      },
    },
  );
  return object === null
    ? null
    : mapWrite(mapWorkshopR2Metadata(object, 'private', config, pathname));
}

export function createWorkshopR2RegistryCurrentPointerStore(
  config: WorkshopR2RuntimeConfig,
  privateBucket: R2Bucket,
): WorkshopRegistryCurrentPointerStorePort {
  const pathname = buildRegistryCurrentBlobPathname();
  const privateStore = createStore('private', privateBucket, config, liveRunner);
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
