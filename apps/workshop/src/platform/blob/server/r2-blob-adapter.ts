import 'server-only';

import {
  buildRegistryCurrentBlobPathname,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobBody,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobReadOptions,
  type WorkshopBlobStorePort,
  type WorkshopBlobWriteResult,
  type WorkshopPrivateBlobStorePort,
  type WorkshopRegistryCurrentPointerStorePort,
  type WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';
import {
  WorkshopBlobPreconditionFailedError,
  WorkshopBlobProtocolError,
} from './errors';
import { createWorkshopR2ClientUploadHandler } from './r2-client-upload';
import {
  createWorkshopR2ReadStore,
  mapWorkshopR2Metadata,
  runWorkshopR2Bounded,
  type WorkshopR2Buckets,
} from './r2-blob-read';
import type { WorkshopR2RuntimeConfig } from './r2-runtime-config';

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
): WorkshopBlobStorePort<Access> {
  const readStore = createWorkshopR2ReadStore(access, bucket, config);
  const store: WorkshopBlobStorePort<Access> = Object.freeze({
    ...readStore,
    async put(input) {
      requireWriteSize(input);
      const object = await runWorkshopR2Bounded(input.signal, () => bucket.put(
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
        mapWorkshopR2Metadata(object, access, config, input.pathname),
        verifiedSha256,
      );
    },
    async delete(pathname, options) {
      if (options?.ifMatch !== undefined) {
        const current = await runWorkshopR2Bounded(options.signal, () => bucket.head(pathname));
        if (current === null) return;
        if (current.etag !== options.ifMatch.replace(/^"|"$/gu, '')) {
          throw new WorkshopBlobPreconditionFailedError();
        }
      }
      await runWorkshopR2Bounded(options?.signal, () => bucket.delete(pathname));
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
  const object = await runWorkshopR2Bounded(input.signal, () => bucket.put(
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
    : mapWrite(mapWorkshopR2Metadata(object, 'private', config, pathname));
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
