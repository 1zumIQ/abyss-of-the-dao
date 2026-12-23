import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import type { WorkshopTransactionRunner } from '@daoyuan/database/workshop/contract';

import * as Effect from 'effect/Effect';

import { markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WorkshopImageError,
  isAuthenticWorkshopImageError,
  normalizedImageUploadSchemaV1,
  sameNormalizedPrivateImageMetadata,
  type NormalizeImageUploadCommandV1,
  type NormalizedImageUploadV1,
  type NormalizedPrivateImageMetadataV1,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  buildPrivateImageBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { v7 as uuidV7 } from 'uuid';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import {
  failWhenAborted,
  workshopAssetCallWithin,
  workshopAssetWorkWithDeadlineSignal,
} from './deadline';
import { requireWorkshopImageComputeTimeout } from './image-normalization-policy';
import type {
  NormalizedWorkshopImage,
  NormalizeWorkshopImageInput,
  NormalizeWorkshopImageOptions,
} from './image-normalizer-contract';
import {
  isConcurrentIntentSettlement,
  deferCommittedCleanupOutbox,
  imagePersistenceStep,
  runCommittedImageMutation,
  settleAfterFailure,
  type AssetRequestOptions,
} from './operation-primitives';
import type {
  NormalizeImageAdmission,
  NormalizeImageClaim,
  WorkshopImageNormalizationPersistence,
} from './persistence';

export type WorkshopImageNormalizer = (
  input: NormalizeWorkshopImageInput,
  options?: NormalizeWorkshopImageOptions,
) => Promise<NormalizedWorkshopImage>;

/**
 * A source body as framed by the caller's transport. The upload intent must
 * agree with `byteLength` and `mediaType` before any byte is read.
 */
export type WorkshopImageSourceUpload = Readonly<{
  byteLength: number;
  mediaType: WorkshopSourceImageMediaType;
  /** Reads exactly `byteLength` bytes and stops when `signal` aborts. */
  readBytes: (signal: AbortSignal) => Promise<Uint8Array>;
}>;

/**
 * Opens the source only after the upload intent is authorized. Throwing here
 * rejects the intent like any other unacceptable source.
 */
export type WorkshopImageSourceOpener = () => WorkshopImageSourceUpload;

export type WorkshopImageNormalizationOperations = Readonly<{
  /**
   * Owns the whole normalization lifecycle: authorize the intent, accept the
   * declared source before its deadline, then claim, normalize, store, and
   * settle. Every failure after authorization terminalizes the intent.
   */
  normalizeUpload: (
    request: Request,
    command: NormalizeImageUploadCommandV1,
    openSource: WorkshopImageSourceOpener,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<NormalizedImageUploadV1>;
}>;

type AcceptedImageSource = Readonly<{
  bytes: Uint8Array;
  mediaType: WorkshopSourceImageMediaType;
}>;

type WorkshopImageNormalizationBlobPort = Readonly<{
  environment: PackageReleaseEnvironment;
  privateStore: WorkshopBlobStorePort<'private'>;
}>;

/**
 * Names one lifecycle stage for tracing and failure phases; must keep the
 * operation's outcome.
 */
type WorkshopImageNormalizationStageRunner = <Result>(
  stage: WorkshopImageNormalizationStage,
  operation: Effect.Effect<Result, unknown>,
) => Effect.Effect<Result, unknown>;

type WorkshopImageNormalizationStage =
  | 'image_admission'
  | 'image_source_read'
  | 'image_claim'
  | 'image_normalize'
  | 'image_canonical_plan'
  | 'image_canonical_write'
  | 'image_finalize'
  | 'image_intent_rejection'
  | 'image_failure_settlement';

const runUntracedStage: WorkshopImageNormalizationStageRunner = (_stage, operation) => operation;

type CreateWorkshopImageNormalizationOperationsOptions<Transaction> = AssetRequestOptions<Transaction> & Readonly<{
  persistence: WorkshopImageNormalizationPersistence<Transaction>;
  blobPlatform: WorkshopImageNormalizationBlobPort;
  runTransaction: WorkshopTransactionRunner<Transaction>;
  normalizeImage: WorkshopImageNormalizer;
  normalizationComputeTimeoutMs?: number;
  runStage?: WorkshopImageNormalizationStageRunner;
  /** Runs each normalization and its deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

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

/** Every failure once the source is accepted, a bug included, is an image error the intent records. */
function committed<Value>(work: Effect.Effect<Value, unknown>): Effect.Effect<Value, unknown> {
  return work.pipe(failWithRecordedDefects, Effect.mapError(committedFailure));
}

function uploadIntentExpired(message: string): WorkshopImageError {
  return markExpectedRejection(new WorkshopImageError('UPLOAD_INTENT_EXPIRED', message));
}

/**
 * The time left to finish under an intent's upload deadline. An intent
 * deadline never exceeds one upload window; the bound also keeps a stored
 * deadline from extending the wait.
 */
function remainingUploadWindowMs(uploadDeadlineAt: Date, currentTime: Date): number {
  return Math.min(uploadDeadlineAt.getTime() - currentTime.getTime(), WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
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
    runStage: stage = runUntracedStage,
    runner = liveRunner,
  } = options;

  const normalizationComputeTimeoutMs = requireWorkshopImageComputeTimeout(options.normalizationComputeTimeoutMs);

  const putNormalizedImage = Effect.fn('assets.put-normalized-image')(function* (
    claim: NormalizeImageClaim,
    normalized: NormalizedWorkshopImage,
    operationSignal: AbortSignal,
  ) {
    yield* failWhenAborted(operationSignal);
    const pathname = buildPrivateImageBlobPathname({
      packageRecordId: claim.packageRecordId,
      draftId: claim.draftId,
      privateObjectId: claim.privateObjectId,
      sha256: normalized.metadata.sha256,
    });
    // Unwrapping inside the stage attributes a returned rejection to it as well.
    const planned = yield* stage('image_canonical_plan', imagePersistenceStep(
      () => runTransaction((transaction) => persistence.planNormalizedImage(transaction, {
        claim,
        pathname,
        metadata: normalized.metadata,
        plannedAt: now(),
      })),
    ));
    if (!sameNormalizedPrivateImageMetadata(planned.metadata, normalized.metadata)) {
      return yield* Effect.fail(new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'The persisted image plan differs from the normalized bytes',
        { phase: 'canonical_plan' },
      ));
    }
    yield* failWhenAborted(operationSignal);
    const written = yield* stage('image_canonical_write', portStep(() => blobPlatform.privateStore.put({
      pathname,
      body: normalized.bytes,
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      cacheControlMaxAge: 0,
      maximumSizeInBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      expectedSha256: normalized.metadata.sha256,
      signal: operationSignal,
    })));
    yield* failWhenAborted(operationSignal);
    // The integrity-checked put already proved the pathname, bytes and ETag.
    if (written.contentType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE) {
      return yield* Effect.fail(new WorkshopImageError(
        'NORMALIZATION_FAILED',
        'The canonical private image write metadata is invalid',
        { phase: 'canonical_write_verification' },
      ));
    }
    return Object.freeze({
      object: planned,
      blobUrl: written.url,
      etag: written.etag,
    });
  });

  const persistFailure = Effect.fn('assets.persist-normalization-failure')(function* (
    claim: NormalizeImageClaim,
    error: WorkshopImageError,
  ) {
    const failed = yield* imagePersistenceStep(() => runTransaction((transaction) => persistence.failNormalization(
      transaction,
      {
        claim,
        failureCode: error.code,
        failedAt: now(),
        gcOutboxId: generateId(),
      },
    )));
    deferCommittedCleanupOutbox(failed.gcOutboxId, deferCleanupOutbox);
  });

  /** Terminalizes an authorized intent that never reached a normalization claim. */
  function rejectIntent(
    request: Request,
    command: NormalizeImageUploadCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Effect.Effect<void, unknown> {
    return stage('image_intent_rejection', runCommittedImageMutation(
      requestIdentity,
      request,
      environment,
      (actor, transaction) => imagePersistenceStep(() => persistence.rejectNormalization(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: command.uploadIntentId,
        rejectedAt: now(),
        gcOutboxId: generateId(),
      })),
    ).pipe(
      Effect.asVoid,
      // Another request already settled the intent; its own outcome stands.
      Effect.catchIf(isConcurrentIntentSettlement, () => Effect.void),
    )).pipe(
      // A mismatched intent is not this actor's to settle, which its stage recorded; the source's own failure stands.
      Effect.catchIf(
        (error) => isAuthenticWorkshopImageError(error) && error.code === 'DRAFT_NOT_EDITABLE',
        () => Effect.void,
      ),
    );
  }

  function readBeforeDeadline(
    source: WorkshopImageSourceUpload,
    uploadDeadlineAt: Date,
    callerSignal: AbortSignal,
  ): Effect.Effect<Uint8Array, unknown> {
    const remainingMs = remainingUploadWindowMs(uploadDeadlineAt, now());
    if (remainingMs <= 0) return Effect.fail(uploadIntentExpired('The image upload deadline has expired'));
    return workshopAssetCallWithin((signal) => source.readBytes(signal), {
      operation: 'image_source_read',
      durationMs: remainingMs,
      expired: () => uploadIntentExpired('The image upload exceeded its deadline'),
    }, { signal: callerSignal });
  }

  /** Accepts only the body the intent declared, read before the intent deadline. */
  const acceptSource = Effect.fn('assets.accept-image-source')(function* (
    admission: NormalizeImageAdmission,
    openSource: WorkshopImageSourceOpener,
    callerSignal: AbortSignal,
  ) {
    const source = yield* portStep(() => openSource());
    if (
      source.byteLength !== admission.declaredByteLength
      || source.mediaType !== admission.declaredMediaType
    ) {
      return yield* Effect.fail(new WorkshopImageError(
        source.byteLength !== admission.declaredByteLength
          ? 'UPLOAD_DECLARED_SIZE_MISMATCH'
          : 'SOURCE_MEDIA_TYPE_MISMATCH',
        'The source body does not match its upload intent declaration',
      ));
    }
    // The reader returns exactly the declared length, which admission bounded.
    const bytes = yield* readBeforeDeadline(source, admission.uploadDeadlineAt, callerSignal);
    return Object.freeze({ bytes, mediaType: source.mediaType }) satisfies AcceptedImageSource;
  });

  /** Normalizes and stores the claimed source, then finalizes its intent. */
  const completeClaim = Effect.fn('assets.complete-image-claim')(function* (
    request: Request,
    claim: NormalizeImageClaim,
    source: AcceptedImageSource,
  ) {
    const remainingMs = remainingUploadWindowMs(claim.uploadDeadlineAt, now());
    if (remainingMs <= 0) return yield* Effect.fail(uploadIntentExpired('The image upload deadline has expired'));
    yield* failWhenAborted(request.signal);
    // Normalizing and storing finish within the intent's upload deadline. The
    // deadline aborts their signal but the work is awaited: the plan
    // transaction takes no signal, and the failure settlement below must
    // run only after the plan and the put have stopped.
    const prepared = yield* workshopAssetWorkWithDeadlineSignal((operationSignal) => Effect.gen(function* () {
      const normalized = yield* stage('image_normalize', portStep(() => normalizeImage({
        bytes: source.bytes,
        declaredMediaType: claim.declaredMediaType,
      }, {
        signal: operationSignal,
        timeoutMs: normalizationComputeTimeoutMs,
      })));
      yield* failWhenAborted(operationSignal);
      return yield* putNormalizedImage(claim, normalized, operationSignal);
    }), {
      operation: 'image_upload_deadline',
      durationMs: remainingMs,
    }, { signal: request.signal });
    yield* failWhenAborted(request.signal);
    const completedAt = now();
    const finalized = yield* stage('image_finalize', imagePersistenceStep(
      () => runTransaction((transaction) => persistence.finalizeNormalization(transaction, {
        claim,
        pathname: prepared.object.pathname,
        metadata: prepared.object.metadata,
        blobUrl: prepared.blobUrl,
        etag: prepared.etag,
        completedAt,
      })),
    ));
    return normalizedResponse(claim.uploadIntentId, finalized.metadata);
  });

  const normalizeUpload = Effect.fn('assets.normalize-image-upload')(function* (
    request: Request,
    command: NormalizeImageUploadCommandV1,
    openSource: WorkshopImageSourceOpener,
    environment?: Readonly<Record<string, string | undefined>>,
  ) {
    const admission = yield* stage('image_admission', runCommittedImageMutation(
      requestIdentity,
      request,
      environment,
      (actor, transaction) => imagePersistenceStep(() => persistence.authorizeNormalization(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: command.uploadIntentId,
        authorizedAt: now(),
      })),
    ));

    const source = yield* settleAfterFailure(
      stage('image_source_read', acceptSource(admission, openSource, request.signal)),
      () => rejectIntent(request, command, environment),
    );

    const claimedAt = now();
    const claim = yield* settleAfterFailure(committed(stage('image_claim', runCommittedImageMutation(
      requestIdentity,
      request,
      environment,
      (actor, transaction) => imagePersistenceStep(() => persistence.claimNormalization(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: command.uploadIntentId,
        claimedAt,
        receivedByteLength: source.bytes.byteLength,
        receivedMediaType: source.mediaType,
      })),
    ))), () => rejectIntent(request, command, environment));

    return yield* settleAfterFailure(
      committed(completeClaim(request, claim, source)),
      (failure) => stage('image_failure_settlement', persistFailure(claim, committedFailure(failure)).pipe(
        // Another request already settled the intent; its own outcome stands.
        Effect.catchIf(isConcurrentIntentSettlement, () => Effect.void),
      )),
    );
  });

  return Object.freeze({
    normalizeUpload: (request, command, openSource, environment) => runPromise(
      normalizeUpload(request, command, openSource, environment),
      { runner },
    ),
  });
}
