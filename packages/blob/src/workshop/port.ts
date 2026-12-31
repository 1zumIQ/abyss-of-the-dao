import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import type { ServerOwnedBlobPathname } from './pathnames';

export type WorkshopBlobAccess = 'public' | 'private';

type WorkshopBlobMetadataBase = Readonly<{
  pathname: string;
  /** Server-only recovery metadata; preview responses must explicitly omit it. */
  url: string;
  contentType: string;
  contentDisposition: string;
  cacheControl: string;
  etag: string;
  size: number;
  uploadedAt: Date;
}>;

export type WorkshopBlobMetadata<
  Access extends WorkshopBlobAccess = WorkshopBlobAccess,
> = Access extends 'public'
  ? WorkshopBlobMetadataBase & Readonly<{
      /** Canonical provider download URL for immutable public release artifacts. */
      downloadUrl: string;
    }>
  : WorkshopBlobMetadataBase & Readonly<{ downloadUrl?: never }>;

export type WorkshopBlobRead<
  Access extends WorkshopBlobAccess = WorkshopBlobAccess,
> = Readonly<{
  stream: ReadableStream<Uint8Array>;
  metadata: WorkshopBlobMetadata<Access>;
}>;

type WorkshopBlobWrite = Pick<WorkshopBlobMetadataBase,
  'pathname' | 'url' | 'contentType' | 'contentDisposition' | 'etag'
> & Readonly<{
  /** Present only when the provider verified the write against this SHA-256. */
  verifiedSha256?: string;
}>;

export type WorkshopPublicBlobWrite = WorkshopBlobWrite & Readonly<{
  downloadUrl: string;
}>;

export type WorkshopBlobWriteResult<Access extends WorkshopBlobAccess> =
  Access extends 'public' ? WorkshopPublicBlobWrite : WorkshopBlobWrite;

/** Bodies with a synchronously knowable byte length; unbounded streams are intentionally excluded. */
export type WorkshopBlobBody = string | Buffer | Blob | ArrayBuffer;

export type PutWorkshopBlobInput = Readonly<{
  pathname: ServerOwnedBlobPathname;
  body: WorkshopBlobBody;
  contentType: string;
  cacheControlMaxAge: number;
  maximumSizeInBytes: number;
  /**
   * Lowercase content digest. A put that resolves with one wrote exactly these
   * bytes at the requested pathname and returns a nonempty URL and ETag; any
   * other provider result rejects.
   */
  expectedSha256?: string;
  /** A durable caller must observe the issued write before settling its execution. */
  waitForCompletion?: boolean;
  signal?: AbortSignal;
}>;

export type WorkshopBlobOperationOptions = Readonly<{
  signal?: AbortSignal;
}>;

type WorkshopBlobDeleteOptions = WorkshopBlobOperationOptions & Readonly<{
  /** Delete only the exact object version that was read and verified. */
  ifMatch?: string;
  /** Keep waiting for an issued delete; the caller holds a fence for a reusable pathname. */
  waitForCompletion?: boolean;
}>;

export type WorkshopBlobReadOptions = WorkshopBlobOperationOptions & Readonly<{
  /** Optional server-side body budget; previews intentionally omit this. */
  bodyTimeoutMs?: number;
}>;

export type WorkshopRegistryPointerWrite = Pick<PutWorkshopBlobInput,
  'cacheControlMaxAge' | 'maximumSizeInBytes' | 'signal'
> & Readonly<{
  /** Canonical signed descriptor bytes. */
  body: Exclude<WorkshopBlobBody, Blob>;
  contentType: 'application/json';
}>;

type PointerWriteResult<Status extends 'swapped' | 'created'> =
  | Readonly<{ status: Status; blob: WorkshopBlobWrite }>
  | Readonly<{ status: 'conflict' }>;

/**
 * Narrow private provider capability for Registry `current.json` only. The public
 * stable URL is owned by a Route Handler; immutable public objects stay on put-only storage.
 */
export type WorkshopRegistryCurrentPointerStorePort = Readonly<{
  readFresh: (
    options?: WorkshopBlobReadOptions,
  ) => Promise<WorkshopBlobRead<'private'> | null>;
  /** Bootstrap the first pointer without replacing an object that already exists. */
  createIfAbsent: (
    input: WorkshopRegistryPointerWrite,
  ) => Promise<PointerWriteResult<'created'>>;
  compareAndSwap: (
    /** The opaque strong ETag of the last verified pointer read is mandatory for a swap. */
    input: WorkshopRegistryPointerWrite & { readonly expectedEtag: string },
  ) => Promise<PointerWriteResult<'swapped'>>;
}>;

/**
 * Read-only origin capability used by the production Registry readiness probe.
 * Both methods must bypass provider/CDN caches so one probe observes one
 * current private pointer and the exact authenticated public Index it names.
 */
export type WorkshopRegistryReadinessBlobPort = Readonly<{
  environment: PackageReleaseEnvironment;
  readCurrentPointerFresh: (
    options?: WorkshopBlobReadOptions,
  ) => Promise<WorkshopBlobRead<'private'> | null>;
  readPublicIndexFresh: (
    pathname: ServerOwnedBlobPathname,
    options?: WorkshopBlobReadOptions,
  ) => Promise<WorkshopBlobRead<'public'> | null>;
}>;

export type WorkshopBlobStorePort<Access extends WorkshopBlobAccess = WorkshopBlobAccess> = Readonly<{
  access: Access;
  get: (
    pathname: ServerOwnedBlobPathname,
    options?: WorkshopBlobReadOptions,
  ) => Promise<WorkshopBlobRead<Access> | null>;
  head: (
    pathname: ServerOwnedBlobPathname,
    options?: WorkshopBlobOperationOptions,
  ) => Promise<WorkshopBlobMetadata<Access> | null>;
  put: (input: PutWorkshopBlobInput) => Promise<WorkshopBlobWriteResult<Access>>;
  delete: (
    pathname: ServerOwnedBlobPathname,
    options?: WorkshopBlobDeleteOptions,
  ) => Promise<void>;
}>;

export type WorkshopBlobPlatformPort = Readonly<{
  environment: PackageReleaseEnvironment;
  publicStore: WorkshopBlobStorePort<'public'>;
  privateStore: WorkshopBlobStorePort<'private'>;
}>;

/** Exact provider surface for previews and other immutable object reads. */
export type WorkshopBlobReadStorePort<Access extends WorkshopBlobAccess = WorkshopBlobAccess> =
  Pick<WorkshopBlobStorePort<Access>, 'access' | 'get'>;

/** Read-only Blob platform. It cannot upload, overwrite or delete. */
export type WorkshopBlobReadPlatformPort = Readonly<{
  environment: WorkshopBlobPlatformPort['environment'];
  publicStore: WorkshopBlobReadStorePort<'public'>;
  privateStore: WorkshopBlobReadStorePort<'private'>;
}>;
