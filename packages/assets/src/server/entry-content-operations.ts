import 'server-only';

import { createHash } from 'node:crypto';

import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WorkshopImageError,
  isAuthenticWorkshopImageError,
} from '@daoyuan/domain/assets';
import {
  attachedEntryContentSchemaV1,
  begunEntryContentUploadSchemaV1,
  beginEntryContentUploadCommandCodec,
  uploadedEntryContentSchemaV1,
  type AttachEntryContentCommandV1,
  type AttachedEntryContentV1,
  type BegunEntryContentUploadV1,
  type UploadEntryContentCommandV1,
  type UploadedEntryContentV1,
} from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  type WorkshopEntryResourceKind,
  type WorkshopEntryResourceMetadata,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  buildPrivateEntryContentBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import {
  deferCommittedCleanupOutbox,
  runCommittedImageMutation,
  unwrapImagePersistenceResult as unwrap,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
  type WorkshopImageTransactionRunner,
} from './operation-primitives';
import type {
  EntryContentClaim,
  WorkshopEntryContentPersistence,
} from './persistence';

/** One uploaded native object prepared as canonical resource bytes. */
export type WorkshopPreparedEntryContent = Readonly<{
  canonicalBytes: Uint8Array;
  contentVersion: number;
  seed: WorkshopEntryResourceMetadata;
}>;

type IdentifiedEntryContent = WorkshopPreparedEntryContent & Readonly<{
  sha256: string;
  blobId: string;
  byteLength: number;
}>;

/** The object identity Assets owns: the SHA-256 of the canonical resource bytes. */
function identifyEntryContent(prepared: WorkshopPreparedEntryContent): IdentifiedEntryContent {
  const sha256 = createHash('sha256').update(prepared.canonicalBytes).digest('hex');
  return Object.freeze({
    ...prepared,
    sha256,
    blobId: `sha256:${sha256}`,
    byteLength: prepared.canonicalBytes.byteLength,
  });
}

/**
 * Authoring's native-entry importer, injected so Assets never depends on the
 * Editor. It throws an authentic image error for unacceptable content.
 */
export type WorkshopEntryContentPreparer = (input: Readonly<{
  resourceKind: WorkshopEntryResourceKind;
  bytes: Uint8Array;
  scriptAuthoringEnabled: boolean;
}>) => Promise<WorkshopPreparedEntryContent>;

/** A request body as framed by the transport, read only after admission. */
export type WorkshopEntryContentUpload = Readonly<{
  byteLength: number;
  readBytes: (signal: AbortSignal) => Promise<Uint8Array>;
}>;

export type WorkshopEntryContentOperations = Readonly<{
  beginUpload: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<BegunEntryContentUploadV1>;
  uploadContent: (
    request: Request,
    command: UploadEntryContentCommandV1,
    openUpload: () => WorkshopEntryContentUpload,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<UploadedEntryContentV1>;
  attachContent: (
    request: Request,
    command: AttachEntryContentCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<AttachedEntryContentV1>;
}>;

type CreateWorkshopEntryContentOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopEntryContentPersistence<Transaction>;
  requestIdentity: WorkshopRequestIdentity<Transaction>;
  blobPlatform: Readonly<{
    environment: 'preview' | 'production';
    privateStore: WorkshopBlobStorePort<'private'>;
  }>;
  runTransaction: WorkshopImageTransactionRunner<Transaction>;
  prepareEntryContent: WorkshopEntryContentPreparer;
  /** The Editor script availability; script resources are refused while it is closed. */
  isScriptAuthoringEnabled: () => Promise<boolean>;
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  generateRegexId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
}>;

/** The persisted kind of an upload is not known before it is read; both are tried. */
const RESOURCE_KINDS = ['regex', 'script'] as const satisfies readonly WorkshopEntryResourceKind[];

function attachMutationFingerprint(input: AttachEntryContentCommandV1['data']): string {
  return createHash('sha256').update(JSON.stringify({
    draftId: input.draftId,
    uploadIntentId: input.uploadIntentId,
    expectedRevision: input.expectedRevision,
    operation: input.operation,
  })).digest('hex');
}

/** Another request already settled the intent; its own outcome stands. */
function isConcurrentIntentSettlement(error: unknown): boolean {
  return isAuthenticWorkshopImageError(error)
    && ['UPLOAD_INTENT_STATE_CONFLICT', 'UPLOAD_INTENT_NOT_FOUND'].includes(error.code);
}

/**
 * Regex/script resources on the image upload lifecycle: an intent reserves the
 * declared bytes, the body is read before its deadline, prepared by the
 * native importer and stored content-addressed in the package (or resolved to
 * an equal live object), then attached to an entry in the Draft CAS.
 */
export function createWorkshopEntryContentOperations<Transaction>(
  options: CreateWorkshopEntryContentOperationsOptions<Transaction>,
): WorkshopEntryContentOperations {
  const {
    persistence,
    requestIdentity,
    blobPlatform,
    runTransaction,
    prepareEntryContent,
    isScriptAuthoringEnabled,
    deferCleanupOutbox,
    generateId = uuidV7,
    generateRegexId = uuidV4,
    now = () => new Date(),
  } = options;
  const environment = blobPlatform.environment;

  async function requireKindAvailable(kind: WorkshopEntryResourceKind): Promise<boolean> {
    const scriptAuthoringEnabled = await isScriptAuthoringEnabled();
    if (kind === 'script' && !scriptAuthoringEnabled) {
      throw new WorkshopImageError('SCRIPT_AUTHORING_UNAVAILABLE', 'Script authoring is not available');
    }
    return scriptAuthoringEnabled;
  }

  async function readBeforeDeadline(
    upload: WorkshopEntryContentUpload,
    uploadDeadlineAt: Date,
    callerSignal: AbortSignal,
  ): Promise<Uint8Array> {
    const remainingMs = uploadDeadlineAt.getTime() - now().getTime();
    if (remainingMs <= 0) {
      throw new WorkshopImageError('UPLOAD_INTENT_EXPIRED', 'The entry-content upload deadline has expired');
    }
    const deadline = new AbortController();
    const timeoutId = setTimeout(() => deadline.abort(new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The entry-content upload exceeded its deadline',
    )), Math.min(remainingMs, WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS));
    try {
      return await upload.readBytes(AbortSignal.any([callerSignal, deadline.signal]));
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** Authorizes the intent under whichever resource kind it was begun as. */
  async function authorize(
    request: Request,
    uploadIntentId: string,
    requestEnvironment: Readonly<Record<string, string | undefined>> | undefined,
  ) {
    return runCommittedImageMutation(requestIdentity, request, requestEnvironment, async (actor, transaction) => {
      for (const resourceKind of RESOURCE_KINDS) {
        const admitted = await persistence.authorizeContent(transaction, {
          actor,
          environment,
          uploadIntentId,
          resourceKind,
          authorizedAt: now(),
        });
        if (admitted.ok || admitted.code !== 'UPLOAD_INTENT_NOT_FOUND') return unwrap(admitted);
      }
      throw new WorkshopImageError('UPLOAD_INTENT_NOT_FOUND', 'The requested upload does not exist');
    });
  }

  async function rejectIntent(
    request: Request,
    uploadIntentId: string,
    resourceKind: WorkshopEntryResourceKind,
    requestEnvironment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<void> {
    try {
      const gcOutboxId = generateId();
      await runCommittedImageMutation(requestIdentity, request, requestEnvironment, async (actor, transaction) => (
        unwrap(await persistence.rejectContent(transaction, {
          actor,
          environment,
          uploadIntentId,
          resourceKind,
          rejectedAt: now(),
          gcOutboxId,
        }))
      ));
    } catch (error) {
      if (!isConcurrentIntentSettlement(error)) throw error;
    }
  }

  async function failClaim(claim: EntryContentClaim, error: unknown): Promise<void> {
    const failureCode = isAuthenticWorkshopImageError(error) ? error.code : 'UPLOAD_INTENT_STATE_CONFLICT';
    try {
      const failed = unwrap(await runTransaction((transaction) => persistence.failContent(transaction, {
        claim,
        failureCode,
        failedAt: now(),
        gcOutboxId: generateId(),
      })));
      deferCommittedCleanupOutbox(failed.gcOutboxId, deferCleanupOutbox);
    } catch (settlementError) {
      if (!isConcurrentIntentSettlement(settlementError)) throw settlementError;
    }
  }

  async function storeObject(
    claim: EntryContentClaim,
    prepared: IdentifiedEntryContent,
    signal: AbortSignal,
  ): Promise<boolean> {
    const pathname = buildPrivateEntryContentBlobPathname({
      packageRecordId: claim.packageRecordId,
      sha256: prepared.sha256,
    });
    const resolved = unwrap(await runTransaction((transaction) => persistence.resolveContent(transaction, {
      claim,
      prepared,
      pathname,
      resolvedAt: now(),
    })));
    if (resolved.kind === 'reused') return true;
    signal.throwIfAborted();
    const written = await blobPlatform.privateStore.put({
      pathname,
      body: Buffer.from(prepared.canonicalBytes),
      contentType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
      cacheControlMaxAge: 0,
      maximumSizeInBytes: WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
      expectedSha256: prepared.sha256,
      signal,
    });
    if (
      written.pathname !== pathname
      || written.contentType !== WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE
      || written.url.length === 0
      || written.etag.length === 0
      || (written.verifiedSha256 !== undefined && written.verifiedSha256 !== prepared.sha256)
    ) {
      throw new WorkshopImageError('PRIVATE_IMAGE_NOT_AVAILABLE', 'The entry-content write metadata is invalid');
    }
    unwrap(await runTransaction((transaction) => persistence.finalizeContent(transaction, {
      claim,
      blobUrl: written.url,
      etag: written.etag,
      completedAt: now(),
    })));
    return false;
  }

  return Object.freeze({
    async beginUpload(request, rawCommand, requestEnvironment) {
      const command = beginEntryContentUploadCommandCodec.decode(rawCommand);
      await requireKindAvailable(command.data.resourceKind);
      const createdAt = now();
      const record = Object.freeze({
        environment,
        draftId: command.data.draftId,
        clientRequestId: command.data.clientRequestId,
        resourceKind: command.data.resourceKind,
        declaredByteLength: command.data.declaredByteLength,
        uploadIntentId: generateId(),
        privateObjectId: generateId(),
        createdAt,
        uploadDeadlineAt: new Date(createdAt.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS),
        expiryOutboxId: generateId(),
      });
      const reserved = await runCommittedImageMutation(
        requestIdentity,
        request,
        requestEnvironment,
        async (actor, transaction) => unwrap(await persistence.beginUpload(transaction, { ...record, actor })),
      );
      deferCommittedCleanupOutbox(reserved.expiryOutboxId, deferCleanupOutbox);
      return begunEntryContentUploadSchemaV1.parse({
        schemaVersion: 1,
        data: {
          uploadIntentId: reserved.uploadIntentId,
          status: 'reserved',
          uploadDeadlineAt: reserved.uploadDeadlineAt.toISOString(),
          maximumSizeInBytes: WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
          mediaType: WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
        },
      });
    },

    async uploadContent(request, command, openUpload, requestEnvironment) {
      const { uploadIntentId } = command.data;
      const admission = await authorize(request, uploadIntentId, requestEnvironment);

      let bytes: Uint8Array;
      let scriptAuthoringEnabled: boolean;
      try {
        scriptAuthoringEnabled = await requireKindAvailable(admission.resourceKind);
        const upload = openUpload();
        if (upload.byteLength !== admission.declaredByteLength) {
          throw new WorkshopImageError(
            'UPLOAD_DECLARED_SIZE_MISMATCH',
            'The entry-content body does not match its upload declaration',
          );
        }
        bytes = await readBeforeDeadline(upload, admission.uploadDeadlineAt, request.signal);
      } catch (error) {
        await rejectIntent(request, uploadIntentId, admission.resourceKind, requestEnvironment);
        throw error;
      }

      let claim: EntryContentClaim;
      try {
        claim = await runCommittedImageMutation(requestIdentity, request, requestEnvironment, async (actor, transaction) => (
          unwrap(await persistence.claimContent(transaction, {
            actor,
            environment,
            uploadIntentId,
            resourceKind: admission.resourceKind,
            leaseId: generateId(),
            claimedAt: now(),
            receivedByteLength: bytes.byteLength,
          }))
        ));
      } catch (error) {
        await rejectIntent(request, uploadIntentId, admission.resourceKind, requestEnvironment);
        throw error;
      }

      try {
        const prepared = identifyEntryContent(await prepareEntryContent({
          resourceKind: claim.resourceKind,
          bytes,
          scriptAuthoringEnabled,
        }));
        const reused = await storeObject(claim, prepared, request.signal);
        return uploadedEntryContentSchemaV1.parse({
          schemaVersion: 1,
          data: {
            uploadIntentId,
            status: 'ready',
            resourceKind: claim.resourceKind,
            blobId: prepared.blobId,
            byteLength: prepared.byteLength,
            reused,
            seed: prepared.seed,
          },
        });
      } catch (error) {
        await failClaim(claim, error);
        throw error;
      }
    },

    async attachContent(request, command, requestEnvironment) {
      const { operation } = command.data;
      const scriptAuthoringEnabled = await isScriptAuthoringEnabled();
      const attached = await runCommittedImageMutation(
        requestIdentity,
        request,
        requestEnvironment,
        async (actor, transaction) => {
          const persisted = unwrap(await persistence.attachContent(transaction, {
            actor,
            environment,
            draftId: command.data.draftId,
            uploadIntentId: command.data.uploadIntentId,
            expectedRevision: command.data.expectedRevision,
            operation: operation.kind === 'create'
              ? {
                  kind: 'create',
                  entryId: `entry_${generateId()}`,
                  regexId: generateRegexId(),
                  metadata: { name: operation.name, enabled: operation.enabled, localId: operation.localId },
                }
              : operation,
            mutationFingerprint: attachMutationFingerprint(command.data),
            attachedAt: now(),
            scriptAuthoringEnabled,
          }));
          return persisted;
        },
      );
      return attachedEntryContentSchemaV1.parse({ schemaVersion: 1, data: attached });
    },
  });
}
