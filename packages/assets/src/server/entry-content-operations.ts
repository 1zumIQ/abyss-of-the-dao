import 'server-only';

import type { WorkshopTransactionRunner } from '@daoyuan/database/workshop/contract';

import * as Effect from 'effect/Effect';

import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WorkshopImageError,
  isAuthenticWorkshopImageError,
} from '@daoyuan/domain/assets';
import {
  attachedEntryContentSchemaV1,
  begunEntryContentUploadSchemaV1,
  type BeginEntryContentUploadCommandV1,
  uploadedEntryContentSchemaV1,
  WORKSHOP_ENTRY_CONTENT_UPLOAD_DEADLINE_MS,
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
import {
  buildPrivateEntryContentBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { workshopAssetCallWithin } from './deadline';

import { entryContentAttachmentFingerprint } from './drizzle-entry-content-attachment';
import {
  identifyEntryContentBytes,
  putEntryContentObject,
  type EntryContentObjectIdentity,
} from './entry-content-object';
import {
  deferCommittedCleanupOutbox,
  imagePersistenceStep,
  runCommittedImageMutation,
  type AssetRequestOptions,
  type WorkshopImageIdGenerator,
} from './operation-primitives';
import type {
  BeginEntryContentUploadRecord,
  PreparedPatch,
  AttachEntryContentRecord,
  EntryContentClaim,
  PersistedAttachedEntryContent,
  WorkshopEntryContentPersistence,
  WorkshopImagePersistenceResult,
} from './persistence';

/** One uploaded native object prepared as canonical resource bytes. */
export type WorkshopPreparedEntryContent = Readonly<{
  canonicalBytes: Uint8Array;
  contentVersion: number;
  seed: WorkshopEntryResourceMetadata;
}>;

type PreparedResource = Pick<WorkshopPreparedEntryContent, 'canonicalBytes' | 'contentVersion'>;

function identifyEntryContent<Resource extends PreparedResource>(resource: Resource) {
  return Object.freeze({ ...resource, ...identifyEntryContentBytes(resource.canonicalBytes) });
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
    command: BeginEntryContentUploadCommandV1,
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

type CreateWorkshopEntryContentOperationsOptions<Transaction> = AssetRequestOptions<Transaction> & Readonly<{
  persistence: WorkshopEntryContentPersistence<Transaction>;
  /** Editor applies the ready upload in the mutation actor's transaction. */
  applyPreparedContent: (
    transaction: Transaction,
    record: AttachEntryContentRecord,
  ) => Promise<WorkshopImagePersistenceResult<PersistedAttachedEntryContent>>;
  blobPlatform: Readonly<{
    environment: 'preview' | 'production';
    privateStore: WorkshopBlobStorePort<'private'>;
  }>;
  runTransaction: WorkshopTransactionRunner<Transaction>;
  prepareEntryContent: WorkshopEntryContentPreparer;
  /** The Editor script availability; script resources are refused while it is closed. */
  isScriptAuthoringEnabled: () => Promise<boolean>;
  generateRegexId?: WorkshopImageIdGenerator;
  /** Runs each operation and its upload deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

function attachMutationFingerprint(input: AttachEntryContentCommandV1['data']): string {
  return entryContentAttachmentFingerprint({
    draftId: input.draftId,
    uploadIntentId: input.uploadIntentId,
    expectedRevision: input.expectedRevision,
    operation: input.operation,
  });
}

/** Another request already settled the intent; its own outcome stands. */
function isConcurrentIntentSettlement(error: unknown): boolean {
  return isAuthenticWorkshopImageError(error)
    && ['UPLOAD_INTENT_STATE_CONFLICT', 'UPLOAD_INTENT_NOT_FOUND'].includes(error.code);
}

type EntryStoreOptions<Transaction> = Pick<CreateWorkshopEntryContentOperationsOptions<Transaction>,
  'persistence' | 'blobPlatform' | 'runTransaction' | 'deferCleanupOutbox' | 'generateId' | 'now'>;

function entryContentStore<Transaction>(options: EntryStoreOptions<Transaction>) {
  const { persistence, blobPlatform, runTransaction, deferCleanupOutbox, generateId = uuidV7, now = () => new Date() } = options;
  const { environment } = blobPlatform;

  function reservation(data: BeginEntryContentUploadCommandV1['data']) {
    const createdAt = now();
    return Object.freeze({
      environment,
      draftId: data.draftId,
      clientRequestId: data.clientRequestId,
      resourceKind: data.resourceKind,
      declaredByteLength: data.declaredByteLength,
      uploadIntentId: generateId(),
      privateObjectId: generateId(),
      createdAt,
      uploadDeadlineAt: new Date(createdAt.getTime() + WORKSHOP_ENTRY_CONTENT_UPLOAD_DEADLINE_MS),
      expiryOutboxId: generateId(),
    });
  }

  function failClaim(claim: EntryContentClaim, error: unknown): Effect.Effect<void, unknown> {
    const failureCode = isAuthenticWorkshopImageError(error) ? error.code : 'UPLOAD_INTENT_STATE_CONFLICT';
    return imagePersistenceStep(() => runTransaction((transaction) => persistence.failContent(transaction, {
      claim,
      failureCode,
      failedAt: now(),
      gcOutboxId: generateId(),
    }))).pipe(
      Effect.map((failed) => deferCommittedCleanupOutbox(failed.gcOutboxId, deferCleanupOutbox)),
      Effect.catchDefect(Effect.fail),
      // Another request already settled the intent; its own outcome stands.
      Effect.catchIf(isConcurrentIntentSettlement, () => Effect.void),
    );
  }

  const storeObject = Effect.fn('assets.store-entry-content-object')(function* (
    claim: EntryContentClaim,
    prepared: PreparedResource & EntryContentObjectIdentity,
    signal?: AbortSignal,
  ) {
    const pathname = buildPrivateEntryContentBlobPathname({
      packageRecordId: claim.packageRecordId,
      sha256: prepared.sha256,
    });
    const resolved = yield* imagePersistenceStep(() => runTransaction((transaction) => persistence.resolveContent(transaction, {
      claim,
      prepared,
      pathname,
      resolvedAt: now(),
      gcOutboxId: generateId(),
    })));
    if (resolved.kind === 'deleting') {
      // The client retries; settling the deletion now lets its retry store the bytes again.
      deferCommittedCleanupOutbox(resolved.gcOutboxId, deferCleanupOutbox);
      return yield* Effect.fail(new WorkshopImageError('PRIVATE_RESOURCE_BUSY', 'An equal private resource is still being deleted'));
    }
    if (resolved.kind === 'reused') return true;
    signal?.throwIfAborted();
    const written = yield* putEntryContentObject(blobPlatform.privateStore, {
      pathname,
      canonicalBytes: prepared.canonicalBytes,
      sha256: prepared.sha256,
      ...(signal && { signal }),
    });
    yield* imagePersistenceStep(() => runTransaction((transaction) => persistence.finalizeContent(transaction, {
      claim,
      blobUrl: written.blobUrl,
      etag: written.etag,
      completedAt: now(),
    })));
    return false;
  });

  return { reservation, failClaim, storeObject };
}

/** Server-prepared resources reserve and claim together, before writing private bytes. */
export function preparePatchUpload<Transaction>(
  options: EntryStoreOptions<Transaction>,
  input: Pick<BeginEntryContentUploadRecord, 'actor' | 'draftId' | 'resourceKind'> & PreparedResource,
): Promise<PreparedPatch> {
  return runPromise(Effect.gen(function* () {
    const { reservation, failClaim, storeObject } = entryContentStore(options);
    const { actor, draftId, resourceKind, canonicalBytes, contentVersion } = input;
    const prepared = identifyEntryContent({ canonicalBytes, contentVersion });
    if (prepared.byteLength > WORKSHOP_ENTRY_CONTENT_MAX_BYTES) {
      throw new WorkshopImageError('ENTRY_CONTENT_SIZE_EXCEEDED', 'Entry content exceeds the resource limit');
    }
    const record = reservation({
      draftId, resourceKind, declaredByteLength: prepared.byteLength, clientRequestId: (options.generateId ?? uuidV7)(),
    });
    const { uploadIntentId, environment } = record;
    const identity = { environment, resourceKind, blobId: prepared.blobId, sha256: prepared.sha256, contentVersion };
    const pending = yield* portStep(() => options.runTransaction(transaction => runPromise(
      imagePersistenceStep(() => options.persistence.claimPatch(transaction, { ...record, actor, sha256: prepared.sha256 })),
    )));
    if (!pending) return { ...identity, uploadIntentId: null };
    const { claim, expiryOutboxId } = pending;
    deferCommittedCleanupOutbox(expiryOutboxId, options.deferCleanupOutbox);
    yield* storeObject(claim, prepared).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch(error => failClaim(claim, error).pipe(Effect.andThen(Effect.fail(error)))),
    );
    return { ...identity, uploadIntentId };
  }));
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
    applyPreparedContent,
    requestIdentity,
    blobPlatform,
    prepareEntryContent,
    isScriptAuthoringEnabled,
    deferCleanupOutbox,
    generateId = uuidV7,
    generateRegexId = uuidV4,
    now = () => new Date(),
    runner = liveRunner,
  } = options;
  const environment = blobPlatform.environment;
  const { reservation, failClaim, storeObject } = entryContentStore(options);

  const requireKindAvailable = Effect.fn('assets.require-entry-content-kind')(function* (
    kind: WorkshopEntryResourceKind,
  ) {
    const scriptAuthoringEnabled = yield* portStep(() => isScriptAuthoringEnabled());
    if (kind === 'script' && !scriptAuthoringEnabled) {
      return yield* Effect.fail(new WorkshopImageError('SCRIPT_AUTHORING_UNAVAILABLE', 'Script authoring is not available'));
    }
    return scriptAuthoringEnabled;
  });

  function readBeforeDeadline(
    upload: WorkshopEntryContentUpload,
    uploadDeadlineAt: Date,
    callerSignal: AbortSignal,
  ): Effect.Effect<Uint8Array, unknown> {
    const remainingMs = uploadDeadlineAt.getTime() - now().getTime();
    if (remainingMs <= 0) {
      return Effect.fail(markExpectedRejection(new WorkshopImageError(
        'UPLOAD_INTENT_EXPIRED',
        'The entry-content upload deadline has expired',
      )));
    }
    // An intent deadline never exceeds one upload window; the bound also keeps
    // a stored deadline from extending the wait.
    return workshopAssetCallWithin((signal) => upload.readBytes(signal), {
      operation: 'entry_content_read',
      durationMs: Math.min(remainingMs, WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS),
      expired: () => markExpectedRejection(new WorkshopImageError(
        'UPLOAD_INTENT_EXPIRED',
        'The entry-content upload exceeded its deadline',
      )),
    }, { signal: callerSignal });
  }

  function authorize(
    request: Request,
    uploadIntentId: string,
    requestEnvironment: Readonly<Record<string, string | undefined>> | undefined,
  ) {
    return runCommittedImageMutation(requestIdentity, request, requestEnvironment, (actor, transaction) => (
      imagePersistenceStep(() => persistence.authorizeContent(transaction, {
        actor,
        environment,
        uploadIntentId,
        authorizedAt: now(),
      }))
    ));
  }

  function rejectIntent(
    request: Request,
    uploadIntentId: string,
    resourceKind: WorkshopEntryResourceKind,
    requestEnvironment: Readonly<Record<string, string | undefined>> | undefined,
  ): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const gcOutboxId = generateId();
      return runCommittedImageMutation(requestIdentity, request, requestEnvironment, (actor, transaction) => (
        imagePersistenceStep(() => persistence.rejectContent(transaction, {
          actor,
          environment,
          uploadIntentId,
          resourceKind,
          rejectedAt: now(),
          gcOutboxId,
        }))
      ));
    }).pipe(
      Effect.asVoid,
      Effect.catchDefect(Effect.fail),
      // Another request already settled the intent; its own outcome stands.
      Effect.catchIf(isConcurrentIntentSettlement, () => Effect.void),
    );
  }

  const beginUpload = Effect.fn('assets.begin-entry-content-upload')(function* (
    request: Request,
    command: BeginEntryContentUploadCommandV1,
    requestEnvironment?: Readonly<Record<string, string | undefined>>,
  ) {
    yield* requireKindAvailable(command.data.resourceKind);
    const record = reservation(command.data);
    const reserved = yield* runCommittedImageMutation(
      requestIdentity,
      request,
      requestEnvironment,
      (actor, transaction) => imagePersistenceStep(() => persistence.beginUpload(transaction, { ...record, actor })),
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
  });

  const uploadContent = Effect.fn('assets.upload-entry-content')(function* (
    request: Request,
    command: UploadEntryContentCommandV1,
    openUpload: () => WorkshopEntryContentUpload,
    requestEnvironment?: Readonly<Record<string, string | undefined>>,
  ) {
    const { uploadIntentId } = command.data;
    const admission = yield* authorize(request, uploadIntentId, requestEnvironment);
    const rejectAfter = (error: unknown) => rejectIntent(
      request,
      uploadIntentId,
      admission.resourceKind,
      requestEnvironment,
    ).pipe(Effect.andThen(Effect.fail(error)));

    const { bytes, scriptAuthoringEnabled } = yield* Effect.gen(function* () {
      const enabled = yield* requireKindAvailable(admission.resourceKind);
      const upload = openUpload();
      if (upload.byteLength !== admission.declaredByteLength) {
        return yield* Effect.fail(new WorkshopImageError(
          'UPLOAD_DECLARED_SIZE_MISMATCH',
          'The entry-content body does not match its upload declaration',
        ));
      }
      const read = yield* readBeforeDeadline(upload, admission.uploadDeadlineAt, request.signal);
      return { bytes: read, scriptAuthoringEnabled: enabled };
    }).pipe(Effect.catchDefect(Effect.fail), Effect.catch(rejectAfter));

    const claim = yield* runCommittedImageMutation(requestIdentity, request, requestEnvironment, (actor, transaction) => (
      imagePersistenceStep(() => persistence.claimContent(transaction, {
        actor,
        environment,
        uploadIntentId,
        resourceKind: admission.resourceKind,
        claimedAt: now(),
        receivedByteLength: bytes.byteLength,
      }))
    )).pipe(Effect.catchDefect(Effect.fail), Effect.catch(rejectAfter));

    return yield* Effect.gen(function* () {
      const prepared = identifyEntryContent(yield* portStep(() => prepareEntryContent({
        resourceKind: claim.resourceKind,
        bytes,
        scriptAuthoringEnabled,
      })));
      const reused = yield* storeObject(claim, prepared, request.signal);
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
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => failClaim(claim, error).pipe(Effect.andThen(Effect.fail(error)))),
    );
  });

  const attachContent = Effect.fn('assets.attach-entry-content')(function* (
    request: Request,
    command: AttachEntryContentCommandV1,
    requestEnvironment?: Readonly<Record<string, string | undefined>>,
  ) {
    const { operation } = command.data;
    const scriptAuthoringEnabled = yield* portStep(() => isScriptAuthoringEnabled());
    const attached = yield* runCommittedImageMutation(
      requestIdentity,
      request,
      requestEnvironment,
      (actor, transaction) => imagePersistenceStep(() => applyPreparedContent(transaction, {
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
      })),
    );
    return attachedEntryContentSchemaV1.parse({ schemaVersion: 1, data: attached });
  });

  const run = <Result>(operation: Effect.Effect<Result, unknown>) => runPromise(operation, { runner });
  return Object.freeze({
    beginUpload: (request, command, requestEnvironment) => run(beginUpload(request, command, requestEnvironment)),
    uploadContent: (request, command, openUpload, requestEnvironment) => run(
      uploadContent(request, command, openUpload, requestEnvironment),
    ),
    attachContent: (request, command, requestEnvironment) => run(attachContent(request, command, requestEnvironment)),
  });
}
