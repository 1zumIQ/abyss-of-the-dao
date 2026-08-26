import 'server-only';

import { createHash } from 'node:crypto';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WorkshopImageError,
  normalizedImageUploadSchemaV1,
  workshopSourceImageMediaTypeSchema,
  type NormalizeImageUploadCommandV1,
  type NormalizedImageUploadV1,
  type NormalizedPrivateImageMetadataV1,
  type WorkshopImageErrorCode,
} from '@/modules/assets/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import {
  buildPrivateImageBlobPathname,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobReadOptions,
  type WorkshopBlobStorePort,
} from '@/platform/blob';
import { v7 as uuidV7 } from 'uuid';

import {
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
} from './image-normalization-policy';
import type {
  NormalizedWorkshopImage,
  NormalizeWorkshopImageInput,
  NormalizeWorkshopImageOptions,
} from './image-normalizer-contract';
import {
  deferCommittedCleanupOutbox,
  unwrapImagePersistenceResult as unwrap,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
  type WorkshopImageTransactionRunner,
} from './operation-primitives';
import type {
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  ReadyImageClaim,
  ReservedImageClaim,
  UploadCallbackDescriptor,
  UploadedImageObjectMetadata,
  WorkshopImageNormalizationPersistence,
} from './persistence';

const NORMALIZATION_LEASE_MS = 2 * 60 * 1_000;
const NORMALIZATION_BLOB_BODY_TIMEOUT_MS = 45 * 1_000;
const TERMINAL_NORMALIZATION_FAILURE_CODES: ReadonlySet<WorkshopImageErrorCode> = new Set([
  'UPLOAD_DECLARED_SIZE_MISMATCH',
  'SOURCE_SIZE_EXCEEDED',
  'SOURCE_MEDIA_TYPE_UNSUPPORTED',
  'SOURCE_MEDIA_TYPE_MISMATCH',
  'SOURCE_ANIMATION_NOT_ALLOWED',
  'SOURCE_DIMENSIONS_INVALID',
  'SOURCE_PIXEL_LIMIT_EXCEEDED',
  'SOURCE_EDGE_LIMIT_EXCEEDED',
  'SOURCE_DECODE_FAILED',
  'NORMALIZED_SIZE_EXCEEDED',
  'NORMALIZATION_FAILED',
  'NORMALIZATION_PROVIDER_UNAVAILABLE',
]);

export type WorkshopImageNormalizer = (
  input: NormalizeWorkshopImageInput,
  options?: NormalizeWorkshopImageOptions,
) => Promise<NormalizedWorkshopImage>;

export type WorkshopImageNormalizationOperations = Readonly<{
  normalizeUpload: (
    request: Request,
    command: NormalizeImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<NormalizedImageUploadV1>;
}>;

type WorkshopImageNormalizationBlobPort = Readonly<{
  environment: 'preview' | 'production';
  privateStore: WorkshopBlobStorePort<'private'>;
}>;

type CreateWorkshopImageNormalizationOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopImageNormalizationPersistence<Transaction>;
  requestIdentity: WorkshopRequestIdentity<Transaction>;
  blobPlatform: WorkshopImageNormalizationBlobPort;
  runTransaction: WorkshopImageTransactionRunner<Transaction>;
  normalizeImage: WorkshopImageNormalizer;
  deferTask?: (task: () => Promise<void>) => void;
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
  normalizationComputeTimeoutMs?: number;
}>;

function requireNormalizationComputeTimeout(timeoutMs: number): number {
  if (
    !Number.isSafeInteger(timeoutMs)
    || timeoutMs <= 0
    || timeoutMs > WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS
  ) {
    throw new RangeError(
      `Normalization compute timeout must be between 1 and ${
        WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS
      }`,
    );
  }
  return timeoutMs;
}

function sameNormalizedMetadata(
  left: NormalizedPrivateImageMetadataV1,
  right: NormalizedPrivateImageMetadataV1,
): boolean {
  return left.normalizerVersion === right.normalizerVersion
    && left.blobId === right.blobId
    && left.sha256 === right.sha256
    && left.mimeType === right.mimeType
    && left.width === right.width
    && left.height === right.height
    && left.byteLength === right.byteLength
    && left.blurDataURL === right.blurDataURL;
}

function normalizedResponse(
  uploadIntentId: string,
  metadata: NormalizedPrivateImageMetadataV1,
): NormalizedImageUploadV1 {
  return normalizedImageUploadSchemaV1.parse({
    schemaVersion: 1,
    data: {
      uploadIntentId,
      status: 'ready',
      normalizerVersion: metadata.normalizerVersion,
      mimeType: metadata.mimeType,
      width: metadata.width,
      height: metadata.height,
      byteLength: metadata.byteLength,
      blurDataURL: metadata.blurDataURL,
    },
  });
}


export function createWorkshopImageNormalizationOperations<Transaction>(
  options: CreateWorkshopImageNormalizationOperationsOptions<Transaction>,
): WorkshopImageNormalizationOperations {
  const {
    persistence,
    requestIdentity,
    blobPlatform,
    runTransaction,
    normalizeImage,
    deferTask,
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
    normalizationComputeTimeoutMs: rawNormalizationComputeTimeoutMs =
      WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
  } = options;
  const normalizationComputeTimeoutMs = requireNormalizationComputeTimeout(
    rawNormalizationComputeTimeoutMs,
  );

  function deferCommittedCleanup(outboxId: string | null): void {
    deferCommittedCleanupOutbox(outboxId, deferCleanupOutbox);
  }

  async function renewNormalizationLease(claim: NormalizeImageClaim): Promise<void> {
    const renewedAt = now();
    unwrap(await runTransaction((transaction) => persistence.renewNormalizationLease(
      transaction,
      {
        claim,
        renewedAt,
        leaseExpiresAt: new Date(renewedAt.getTime() + NORMALIZATION_LEASE_MS),
      },
    )));
  }

  async function verifyCanonicalObject(
    object: PersistedPrivateImageObject,
    readOptions: WorkshopBlobReadOptions,
  ): Promise<Readonly<{ url: string; etag: string }>> {
    const stored = await blobPlatform.privateStore.get(object.pathname, readOptions);
    if (!stored) {
      throw new WorkshopImageError(
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        'The canonical private image object is missing',
      );
    }
    if (
      stored.metadata.pathname !== object.pathname
      || stored.metadata.contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
      || stored.metadata.size !== object.metadata.byteLength
    ) {
      await stored.stream.cancel();
      throw new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'The canonical private image metadata does not match its plan',
        { phase: 'canonical_object_verification' },
      );
    }
    const bytes = await readWorkshopBlobWithinLimit(
      stored,
      WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
    );
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== object.metadata.sha256) {
      throw new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'The canonical private image bytes do not match their planned identity',
        { phase: 'canonical_object_verification' },
      );
    }
    return Object.freeze({ url: stored.metadata.url, etag: stored.metadata.etag });
  }

  async function deleteBlobAndConfirm(
    pathname: ServerOwnedBlobPathname,
    signal?: AbortSignal,
  ): Promise<void> {
    await blobPlatform.privateStore.delete(pathname, { signal });
    if (await blobPlatform.privateStore.head(pathname, { signal })) {
      throw new WorkshopImageError(
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        'Workshop Blob deletion could not be verified',
      );
    }
  }

  async function cleanupRawAfterNormalization(
    pathname: ServerOwnedBlobPathname,
  ): Promise<void> {
    const cleanup = async () => {
      try {
        await deleteBlobAndConfirm(pathname);
      } catch {
        // The durable leased reconciliation schedule remains authoritative.
      }
    };
    if (deferTask === undefined) {
      await cleanup();
      return;
    }
    try {
      deferTask(cleanup);
    } catch {
      // A lifecycle adapter failure must not replace a committed ready response.
    }
  }

  async function inspectUploadedQuarantine(
    descriptor: Pick<UploadCallbackDescriptor, 'quarantinePathname' | 'declaredByteLength'>,
    operationOptions?: WorkshopBlobOperationOptions,
  ): Promise<UploadedImageObjectMetadata | null> {
    operationOptions?.signal?.throwIfAborted();
    const uploaded = await blobPlatform.privateStore.head(
      descriptor.quarantinePathname,
      operationOptions,
    );
    if (!uploaded) return null;

    const mediaType = workshopSourceImageMediaTypeSchema.safeParse(uploaded.contentType);
    if (!mediaType.success) {
      throw new WorkshopImageError(
        'SOURCE_MEDIA_TYPE_UNSUPPORTED',
        'The uploaded object media type is not supported',
      );
    }
    if (
      uploaded.pathname !== descriptor.quarantinePathname
      || uploaded.size !== descriptor.declaredByteLength
    ) {
      throw new WorkshopImageError(
        'UPLOAD_DECLARED_SIZE_MISMATCH',
        'The uploaded object does not match its declared size or server-owned path',
      );
    }
    return Object.freeze({
      pathname: uploaded.pathname,
      byteLength: uploaded.size,
      contentType: mediaType.data,
      etag: uploaded.etag,
    });
  }

  async function putOrVerifyNormalizedImage(
    claim: NormalizeImageClaim,
    normalized: NormalizedWorkshopImage,
    operationOptions: WorkshopBlobOperationOptions | undefined,
    readOptions: WorkshopBlobReadOptions,
  ): Promise<Readonly<{
    object: PersistedPrivateImageObject;
    blobUrl: string;
    etag: string;
  }>> {
    const pathname = buildPrivateImageBlobPathname({
      packageRecordId: claim.packageRecordId,
      draftId: claim.draftId,
      privateObjectId: claim.privateObjectId,
      sha256: normalized.metadata.sha256,
    });
    const planned = unwrap(await runTransaction((transaction) => (
      persistence.planNormalizedImage(transaction, {
        claim,
        pathname,
        metadata: normalized.metadata,
        plannedAt: now(),
      })
    )));
    if (!sameNormalizedMetadata(planned.metadata, normalized.metadata)) {
      throw new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'The persisted image plan differs from the normalized bytes',
        { phase: 'canonical_plan' },
      );
    }

    operationOptions?.signal?.throwIfAborted();
    // No canonical write may start unless this worker still owns an unexpired lease.
    // Blob operations are bounded below the renewed lease duration by the adapter.
    await renewNormalizationLease(claim);
    let written: Awaited<ReturnType<WorkshopBlobStorePort<'private'>['put']>>;
    try {
      written = await blobPlatform.privateStore.put({
        pathname,
        body: normalized.bytes,
        contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        cacheControlMaxAge: 0,
        maximumSizeInBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
        expectedSha256: normalized.metadata.sha256,
        signal: operationOptions?.signal,
      });
    } catch (writeError) {
      try {
        const verified = await verifyCanonicalObject(planned, readOptions);
        return Object.freeze({
          object: planned,
          blobUrl: verified.url,
          etag: verified.etag,
        });
      } catch (verificationError) {
        if (
          verificationError instanceof WorkshopImageError
          && verificationError.code === 'PRIVATE_IMAGE_NOT_AVAILABLE'
        ) {
          throw writeError;
        }
        throw verificationError;
      }
    }
    if (written.verifiedSha256 === normalized.metadata.sha256) {
      if (
        written.pathname !== pathname
        || written.contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
        || written.url.length === 0
        || written.etag.length === 0
      ) {
        throw new WorkshopImageError(
          'NORMALIZATION_FAILED',
          'The canonical private image write metadata is invalid',
          { phase: 'canonical_write_verification' },
        );
      }
      return Object.freeze({
        object: planned,
        blobUrl: written.url,
        etag: written.etag,
      });
    }
    const verified = await verifyCanonicalObject(planned, readOptions);
    return Object.freeze({
      object: planned,
      blobUrl: verified.url,
      etag: verified.etag,
    });
  }

  async function loadAndNormalizeQuarantine(
    claim: NormalizeImageClaim,
    readOptions: WorkshopBlobReadOptions,
  ): Promise<NormalizedWorkshopImage> {
    const raw = await blobPlatform.privateStore.get(claim.quarantinePathname, readOptions);
    if (!raw) {
      throw new WorkshopImageError(
        'QUARANTINE_OBJECT_NOT_FOUND',
        'The uploaded quarantine image does not exist',
      );
    }
    if (
      raw.metadata.pathname !== claim.quarantinePathname
      || raw.metadata.size !== claim.uploadedByteLength
      || raw.metadata.etag !== claim.uploadedEtag
      || raw.metadata.contentType !== claim.uploadedContentType
    ) {
      await raw.stream.cancel();
      throw new WorkshopImageError(
        'UPLOAD_DECLARED_SIZE_MISMATCH',
        'The quarantine object no longer matches its signed upload callback',
      );
    }
    const bytes = await readWorkshopBlobWithinLimit(raw, claim.declaredByteLength);
    return normalizeImage({
      bytes,
      declaredMediaType: claim.uploadedContentType,
    }, {
      signal: readOptions.signal,
      timeoutMs: normalizationComputeTimeoutMs,
    });
  }

  async function persistTerminalNormalizationFailure(
    claim: NormalizeImageClaim,
    error: WorkshopImageError,
  ): Promise<void> {
    // Revoke this exact worker's lease before any destructive Blob operation. If a
    // newer worker owns the intent, the CAS fails and the stale worker stops here.
    const failed = unwrap(await runTransaction((transaction) => persistence.failNormalization(
      transaction,
      { claim, failureCode: error.code, failedAt: now(), gcOutboxId: generateId() },
    )));
    deferCommittedCleanup(failed.gcOutboxId);
    // Raw cleanup is deliberately deferred to the leased maintenance path. This
    // worker no longer owns a normalization lease after failNormalization commits.
  }
  async function claimNormalization(
    actor: WorkshopActor,
    transaction: Transaction,
    command: NormalizeImageUploadCommandV1,
  ) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const claimedAt = now();
      return unwrap(await persistence.claimNormalization(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: command.data.uploadIntentId,
        leaseId: generateId(),
        claimedAt,
        leaseExpiresAt: new Date(claimedAt.getTime() + NORMALIZATION_LEASE_MS),
      }));
    }
  async function reconcileReservedUpload(
    claim: ReservedImageClaim,
    operationOptions?: WorkshopBlobOperationOptions,
  ) {
      const metadata = await inspectUploadedQuarantine(claim, operationOptions);
      if (!metadata) {
        throw new WorkshopImageError(
          'QUARANTINE_OBJECT_NOT_FOUND',
          'The uploaded quarantine object is not available yet',
        );
      }
      unwrap(await runTransaction((transaction) => persistence.recordUploadCallback(
        transaction,
        {
          environment: claim.environment,
          uploadIntentId: claim.uploadIntentId,
          metadata,
          uploadedAt: now(),
        },
      )));
    }
  async function completeNormalization(
    claim: NormalizeImageClaim | ReadyImageClaim,
    operationOptions?: WorkshopBlobOperationOptions,
  ) {
      if (claim.kind === 'ready') {
        operationOptions?.signal?.throwIfAborted();
        return normalizedResponse(claim.uploadIntentId, claim.metadata);
      }
      let permitClosed = false;
      try {
        operationOptions?.signal?.throwIfAborted();
        const readOptions: WorkshopBlobReadOptions = {
          ...operationOptions,
          bodyTimeoutMs: NORMALIZATION_BLOB_BODY_TIMEOUT_MS,
        };

        let prepared: Readonly<{
          object: PersistedPrivateImageObject;
          blobUrl: string;
          etag: string;
        }>;
        try {
          if (claim.existingObject) {
            if (claim.existingObject.state !== 'planned') {
              throw new WorkshopImageError(
                'UPLOAD_INTENT_STATE_CONFLICT',
                'A processing image upload has a non-planned canonical object',
              );
            }
            try {
              const verified = await verifyCanonicalObject(claim.existingObject, readOptions);
              prepared = Object.freeze({
                object: claim.existingObject,
                blobUrl: verified.url,
                etag: verified.etag,
              });
            } catch (error) {
              if (
                !(error instanceof WorkshopImageError)
                || error.code !== 'PRIVATE_IMAGE_NOT_AVAILABLE'
              ) {
                throw error;
              }
              const normalized = await loadAndNormalizeQuarantine(claim, readOptions);
              if (!sameNormalizedMetadata(claim.existingObject.metadata, normalized.metadata)) {
                throw new WorkshopImageError(
                  'NORMALIZATION_FAILED',
                  'A retried normalization does not match its persisted canonical plan',
                  { phase: 'canonical_plan' },
                );
              }
              prepared = await putOrVerifyNormalizedImage(
                claim,
                normalized,
                operationOptions,
                readOptions,
              );
            }
          } else {
            prepared = await putOrVerifyNormalizedImage(
              claim,
              await loadAndNormalizeQuarantine(claim, readOptions),
              operationOptions,
              readOptions,
            );
          }
        } catch (error) {
          if (
            error instanceof WorkshopImageError
            && TERMINAL_NORMALIZATION_FAILURE_CODES.has(error.code)
          ) {
            await persistTerminalNormalizationFailure(claim, error);
            permitClosed = true;
          }
          throw error;
        }

        if (prepared.object.state !== 'planned') {
          throw new WorkshopImageError(
            'UPLOAD_INTENT_STATE_CONFLICT',
            'The normalized private image plan is not pending finalization',
          );
        }
        operationOptions?.signal?.throwIfAborted();
        await renewNormalizationLease(claim);
        const finalized = unwrap(await runTransaction((transaction) => (
          persistence.finalizeNormalization(transaction, {
            claim,
            pathname: prepared.object.pathname,
            metadata: prepared.object.metadata,
            blobUrl: prepared.blobUrl,
            etag: prepared.etag,
            completedAt: now(),
            gcOutboxId: generateId(),
          })
        )));
        permitClosed = true;
        deferCommittedCleanup(finalized.gcOutboxId);
        await cleanupRawAfterNormalization(claim.quarantinePathname);
        return normalizedResponse(claim.uploadIntentId, finalized.metadata);
      } finally {
        if (!permitClosed) {
          await runTransaction((transaction) => persistence.releaseNormalization(
            transaction,
            { claim, releasedAt: now() },
          ));
        }
      }
    }

  async function withMutation<Result>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  ): Promise<Result> {
    const outcome = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await mutation(actor, transaction),
      ),
      environment,
    );
    return outcome.result;
  }

  return Object.freeze({
    async normalizeUpload(request, command, environment) {
      let normalization = await withMutation(
        request,
        environment,
        (actor, transaction) => claimNormalization(actor, transaction, command),
      );
      if (normalization.kind === 'reserved') {
        await reconcileReservedUpload(normalization, { signal: request.signal });
        normalization = await withMutation(
          request,
          environment,
          (actor, transaction) => claimNormalization(actor, transaction, command),
        );
      }
      if (normalization.kind === 'reserved') {
        throw new WorkshopImageError(
          'UPLOAD_INTENT_STATE_CONFLICT',
          'The image upload could not advance to normalization',
        );
      }
      return completeNormalization(normalization, { signal: request.signal });
    },
  });
}
