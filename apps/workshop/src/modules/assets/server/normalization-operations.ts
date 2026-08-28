import 'server-only';

import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  isAuthenticWorkshopImageError,
  normalizedImageUploadSchemaV1,
  type NormalizeImageUploadCommandV1,
  type NormalizedImageUploadV1,
  type NormalizedPrivateImageMetadataV1,
  type WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import {
  buildPrivateImageBlobPathname,
  type WorkshopBlobStorePort,
} from '@/platform/blob';
import { v7 as uuidV7 } from 'uuid';

import { WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS } from './image-normalization-policy';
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
  NormalizeImageAdmission,
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  WorkshopImageNormalizationPersistence,
} from './persistence';

export type WorkshopImageNormalizer = (
  input: NormalizeWorkshopImageInput,
  options?: NormalizeWorkshopImageOptions,
) => Promise<NormalizedWorkshopImage>;

export type WorkshopImageNormalizationSource = Readonly<{
  bytes: Uint8Array;
  mediaType: WorkshopSourceImageMediaType;
}>;

export type WorkshopImageNormalizationOperations = Readonly<{
  authorizeNormalization: (
    request: Request,
    command: NormalizeImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<NormalizeImageAdmission>;
  rejectNormalization: (
    request: Request,
    command: NormalizeImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<void>;
  normalizeUpload: (
    request: Request,
    command: NormalizeImageUploadCommandV1,
    source: WorkshopImageNormalizationSource,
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

function committedFailure(error: unknown): WorkshopImageError {
  return isAuthenticWorkshopImageError(error)
    ? error
    : new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'The image could not be normalized safely',
        { cause: error },
      );
}

function isConcurrentIntentSettlement(error: unknown): boolean {
  return isAuthenticWorkshopImageError(error)
    && (
      error.code === 'UPLOAD_INTENT_NOT_FOUND'
      || error.code === 'UPLOAD_INTENT_STATE_CONFLICT'
    );
}

function normalizationSignal(
  callerSignal: AbortSignal,
  uploadDeadlineAt: Date,
  currentTime: Date,
): AbortSignal {
  const remainingMs = uploadDeadlineAt.getTime() - currentTime.getTime();
  if (remainingMs <= 0) {
    return AbortSignal.abort(new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The image upload deadline has expired',
    ));
  }
  return AbortSignal.any([
    callerSignal,
    AbortSignal.timeout(Math.min(remainingMs, WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS)),
  ]);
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
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
    normalizationComputeTimeoutMs: rawNormalizationComputeTimeoutMs =
      WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
  } = options;
  const normalizationComputeTimeoutMs = requireNormalizationComputeTimeout(
    rawNormalizationComputeTimeoutMs,
  );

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

  async function putNormalizedImage(
    claim: NormalizeImageClaim,
    normalized: NormalizedWorkshopImage,
    operationSignal: AbortSignal,
  ): Promise<Readonly<{
    object: PersistedPrivateImageObject;
    blobUrl: string;
    etag: string;
  }>> {
    operationSignal.throwIfAborted();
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
    operationSignal.throwIfAborted();
    const written = await blobPlatform.privateStore.put({
      pathname,
      body: normalized.bytes,
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      cacheControlMaxAge: 0,
      maximumSizeInBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      expectedSha256: normalized.metadata.sha256,
      signal: operationSignal,
    });
    operationSignal.throwIfAborted();
    if (
      written.pathname !== pathname
      || written.contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
      || written.url.length === 0
      || written.etag.length === 0
      || (
        written.verifiedSha256 !== undefined
        && written.verifiedSha256 !== normalized.metadata.sha256
      )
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

  async function persistFailure(
    claim: NormalizeImageClaim,
    error: WorkshopImageError,
  ): Promise<void> {
    const failed = unwrap(await runTransaction((transaction) => persistence.failNormalization(
      transaction,
      {
        claim,
        failureCode: error.code,
        failedAt: now(),
        gcOutboxId: generateId(),
      },
    )));
    deferCommittedCleanupOutbox(failed.gcOutboxId, deferCleanupOutbox);
  }

  async function persistRejection(
    request: Request,
    command: NormalizeImageUploadCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<void> {
    const rejected = await withMutation(
      request,
      environment,
      async (actor, transaction) => {
        requireWorkshopCapability(actor, 'edit_owned_mod');
        return unwrap(await persistence.rejectNormalization(transaction, {
          actor,
          environment: blobPlatform.environment,
          uploadIntentId: command.data.uploadIntentId,
          rejectedAt: now(),
          gcOutboxId: generateId(),
        }));
      },
    );
    deferCommittedCleanupOutbox(rejected.gcOutboxId, deferCleanupOutbox);
  }

  return Object.freeze({
    async authorizeNormalization(request, command, environment) {
      return withMutation(request, environment, async (actor, transaction) => {
        requireWorkshopCapability(actor, 'edit_owned_mod');
        return unwrap(await persistence.authorizeNormalization(transaction, {
          actor,
          environment: blobPlatform.environment,
          uploadIntentId: command.data.uploadIntentId,
          authorizedAt: now(),
        }));
      });
    },

    async rejectNormalization(request, command, environment) {
      try {
        await persistRejection(request, command, environment);
      } catch (error) {
        if (isConcurrentIntentSettlement(error)) return;
        throw error;
      }
    },

    async normalizeUpload(request, command, source, environment) {
      if (source.bytes.byteLength <= 0 || source.bytes.byteLength > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
        throw new WorkshopImageError(
          'SOURCE_SIZE_EXCEEDED',
          'The source image exceeds its accepted size',
        );
      }
      const claimedAt = now();
      let claim: NormalizeImageClaim;
      try {
        claim = await withMutation(request, environment, async (actor, transaction) => {
          requireWorkshopCapability(actor, 'edit_owned_mod');
          return unwrap(await persistence.claimNormalization(transaction, {
            actor,
            environment: blobPlatform.environment,
            uploadIntentId: command.data.uploadIntentId,
            leaseId: generateId(),
            claimedAt,
            receivedByteLength: source.bytes.byteLength,
            receivedMediaType: source.mediaType,
          }));
        });
      } catch (error) {
        const failure = committedFailure(error);
        try {
          await persistRejection(request, command, environment);
        } catch (rejectionError) {
          if (!isConcurrentIntentSettlement(rejectionError)) throw rejectionError;
        }
        throw failure;
      }

      try {
        const operationSignal = normalizationSignal(
          request.signal,
          claim.uploadDeadlineAt,
          now(),
        );
        operationSignal.throwIfAborted();
        const normalized = await normalizeImage({
          bytes: source.bytes,
          declaredMediaType: claim.declaredMediaType,
        }, {
          signal: operationSignal,
          timeoutMs: normalizationComputeTimeoutMs,
        });
        operationSignal.throwIfAborted();
        const prepared = await putNormalizedImage(
          claim,
          normalized,
          operationSignal,
        );
        operationSignal.throwIfAborted();
        const completedAt = now();
        const finalized = unwrap(await runTransaction((transaction) => (
          persistence.finalizeNormalization(transaction, {
            claim,
            pathname: prepared.object.pathname,
            metadata: prepared.object.metadata,
            blobUrl: prepared.blobUrl,
            etag: prepared.etag,
            completedAt,
          })
        )));
        return normalizedResponse(claim.uploadIntentId, finalized.metadata);
      } catch (error) {
        const failure = committedFailure(error);
        try {
          await persistFailure(claim, failure);
        } catch (settlementError) {
          if (!isConcurrentIntentSettlement(settlementError)) throw settlementError;
        }
        throw failure;
      }
    },
  });
}
