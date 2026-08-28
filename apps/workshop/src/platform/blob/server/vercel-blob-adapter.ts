import 'server-only';

import {
  BlobPreconditionFailedError,
  del as vercelDel,
  put as vercelPut,
} from '@vercel/blob';
import { z } from 'zod';

import {
  buildRegistryCurrentBlobPathname,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobAccess,
  type WorkshopBlobDeleteOptions,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobReadOptions,
  type WorkshopRegistryCurrentPointerStorePort,
  type WorkshopRegistryReadinessBlobPort,
  type WorkshopBlobStorePort,
  type WorkshopBlobWriteResult,
} from '@/platform/blob';
import {
  resolveWorkshopRuntimeBlobConfig,
  type WorkshopRuntimeBlobConfig,
} from './runtime-config';
import {
  WorkshopBlobPreconditionFailedError,
  WorkshopBlobProtocolError,
} from './errors';
import {
  createVercelBlobReadStore,
  defaultVercelBlobReadOperations,
  providerBlobIdentitySchema,
  providerTextSchema,
  readWorkshopVercelBlob,
  rejectWorkshopProviderBlobRead,
  runWorkshopVercelBounded,
  type VercelBlobReadOperations,
} from './vercel-blob-read';

export {
  WORKSHOP_BLOB_OPERATION_TIMEOUT_MS,
} from './vercel-blob-read';
export {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProtocolError,
} from './errors';

type VercelPut = typeof vercelPut;
type VercelDelete = typeof vercelDel;

export type VercelBlobOperations = VercelBlobReadOperations & Readonly<{
  put: VercelPut;
  del: VercelDelete;
}>;

const defaultOperations = Object.freeze({
  ...defaultVercelBlobReadOperations,
  put: vercelPut,
  del: vercelDel,
} satisfies VercelBlobOperations);

type ProviderWriteResult = z.infer<typeof providerBlobIdentitySchema>;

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

function createStore<Access extends WorkshopBlobAccess>(
  access: Access,
  token: string,
  operations: VercelBlobOperations,
): WorkshopBlobStorePort<Access> {
  const reads = createVercelBlobReadStore(access, token, operations);
  return Object.freeze({
    ...reads,
    async put(input: PutWorkshopBlobInput) {
      return runWorkshopVercelBounded([input.signal], async (signal) => mapWriteResult(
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
      try {
        await runWorkshopVercelBounded([options?.signal], async (signal) => {
          await operations.del(pathname, {
            token,
            abortSignal: signal,
            ifMatch: options?.ifMatch,
          });
        });
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError) {
          throw new WorkshopBlobPreconditionFailedError({ cause: error });
        }
        throw error;
      }
    },
  });
}

export function createVercelRegistryCurrentPointerStore(
  config: WorkshopRuntimeBlobConfig = resolveWorkshopRuntimeBlobConfig(),
  operations: VercelBlobOperations = defaultOperations,
): WorkshopRegistryCurrentPointerStorePort {
  const pathname = buildRegistryCurrentBlobPathname();
  const readFresh: WorkshopRegistryCurrentPointerStorePort['readFresh'] = async (options) => {
    const blob = await readWorkshopVercelBlob(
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

    return rejectWorkshopProviderBlobRead(blob);
  };

  return Object.freeze({
    readFresh,
    async createIfAbsent(input) {
      try {
        const blob = await runWorkshopVercelBounded([input.signal], async (signal) => mapWriteResult(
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
        const blob = await runWorkshopVercelBounded([input.signal], async (signal) => mapWriteResult(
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

/**
 * Production readiness obtains each object's body and authoritative identity
 * from one uncached authenticated GET. `uploadedAt` is intentionally not part
 * of the readiness contract.
 */
export function createVercelRegistryReadinessBlobPort(
  config: WorkshopRuntimeBlobConfig = resolveWorkshopRuntimeBlobConfig(),
  operations: VercelBlobOperations = defaultOperations,
): WorkshopRegistryReadinessBlobPort {
  return Object.freeze({
    environment: config.environment,
    readCurrentPointerFresh: (
      options?: WorkshopBlobReadOptions,
    ) => readWorkshopVercelBlob(
      'private',
      config.privateToken,
      operations,
      buildRegistryCurrentBlobPathname(),
      options,
      false,
    ),
    readPublicIndexFresh: (
      pathname: ServerOwnedBlobPathname,
      options?: WorkshopBlobReadOptions,
    ) => readWorkshopVercelBlob(
      'public',
      config.publicToken,
      operations,
      pathname,
      options,
      false,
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
    privateStore: createStore('private', config.privateToken, operations),
  });
}
