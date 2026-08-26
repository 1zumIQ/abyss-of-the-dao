import 'server-only';

import {
  BlobPreconditionFailedError,
  del as vercelDel,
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
  type WorkshopPrivateBlobStorePort,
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
  blobPathnameSchema,
  contentTypeSchema,
  createVercelBlobReadStore,
  defaultVercelBlobReadOperations,
  providerBlobIdentitySchema,
  providerTextSchema,
  providerUrlSchema,
  raceWorkshopVercelWithAbort,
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
type VercelHandleUpload = typeof vercelHandleUpload;

export type VercelBlobOperations = VercelBlobReadOperations & Readonly<{
  put: VercelPut;
  del: VercelDelete;
  handleUpload: VercelHandleUpload;
}>;

const defaultOperations = Object.freeze({
  ...defaultVercelBlobReadOperations,
  put: vercelPut,
  del: vercelDel,
  handleUpload: vercelHandleUpload,
} satisfies VercelBlobOperations);

const uploadTextSchema = z.string().max(4_096);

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
  const handleUpload: WorkshopPrivateBlobStorePort['handleUpload'] = async (input) => runWorkshopVercelBounded(
    [input.signal, input.request.signal],
    async (signal) => {
      const context = Object.freeze({ signal });
      const options: HandleUploadOptions = {
        request: input.request,
        body: asHandleUploadBody(input.body),
        token,
        async onBeforeGenerateToken(pathname, clientPayload, multipart) {
          signal.throwIfAborted();
          const policy = parseClientUploadPolicy(await raceWorkshopVercelWithAbort(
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
          await raceWorkshopVercelWithAbort(input.completed({
            blob: mapWriteResult(completion.blob, 'private'),
            tokenPayload: completion.tokenPayload,
          }, context), signal);
        },
      };
      const result = await raceWorkshopVercelWithAbort(operations.handleUpload(options), signal);
      const parsed = providerHandleUploadResultSchema.safeParse(result);
      if (!parsed.success) throw new WorkshopBlobProtocolError('provider');
      return parsed.data;
    },
  );
  return Object.freeze({
    ...store,
    access: 'private' as const,
    async issueUploadGrant(input) {
      if (!input.uploadPolicy.allowedContentTypes.includes(input.contentType)) {
        throw new WorkshopBlobProtocolError('policy');
      }
      const result = await handleUpload({
        request: input.request,
        body: {
          type: 'blob.generate-client-token',
          payload: {
            pathname: input.uploadPolicy.pathname,
            clientPayload: input.uploadPolicy.tokenPayload,
            multipart: false,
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
    privateStore: createPrivateStore(config.privateToken, operations),
  });
}
