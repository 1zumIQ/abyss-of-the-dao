import 'server-only';

import { createHash } from 'node:crypto';

import {
  attachedNormalizedImageSchemaV2,
  attachNormalizedImageCommandCodec,
  beginImageUploadCommandCodec,
  begunImageUploadSchemaV2,
  cancelImageUploadCommandSchemaV1,
  cancelledImageUploadSchemaV1,
  getDraftAssetPreviewCommandSchemaV1,
  getPrivateImagePreviewCommandSchemaV1,
  normalizeImageUploadCommandCodec,
  normalizedImageUploadSchemaV2,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  WorkshopImageError,
  workshopSourceImageMediaTypeSchema,
  type AttachedNormalizedImageV2,
  type BegunImageUploadV2,
  type CancelledImageUploadV1,
  type NormalizedImageUploadV2,
  type NormalizedPrivateImageMetadata,
  type WorkshopImageErrorCode,
  type WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';
import {
  assetIdSchema,
  type AssetId,
} from '@/modules/content/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  buildPrivateImageBlobPathname,
  buildQuarantineBlobPathname,
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobReadOptions,
  type WorkshopBlobStorePort,
  type WorkshopClientUploadPolicy,
} from '@/platform/blob';
import { v7 as uuidV7 } from 'uuid';

import {
  WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
} from './image-normalization-policy';
import type {
  NormalizeWorkshopImageInput,
  NormalizeWorkshopImageOptions,
  NormalizedWorkshopImage,
} from './image-normalizer-contract';
import type {
  BeginImageUploadRecord,
  DraftAssetPreviewDescriptor,
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  PersistedUploadIntent,
  PersistedUploadReservation,
  PrivateImagePreviewDescriptor,
  ReadyImageClaim,
  ReservedImageClaim,
  UploadCallbackDescriptor,
  UploadedImageObjectMetadata,
  WorkshopImageAssetPersistence,
  WorkshopImagePersistenceResult,
} from './persistence';
import {
  WORKSHOP_QUARANTINE_TTL_MS,
} from './retention-policy';

const CLIENT_UPLOAD_TOKEN_TTL_MS = 10 * 60 * 1_000;
const NORMALIZATION_LEASE_MS = 2 * 60 * 1_000;
const PRIVATE_IMAGE_GC_LEASE_MS = 5 * 60 * 1_000;
const EXPIRED_UPLOAD_CLEANUP_LEASE_MS = 5 * 60 * 1_000;
const MAINTENANCE_ITEM_TIMEOUT_MS = 45 * 1_000;
const NORMALIZATION_BLOB_BODY_TIMEOUT_MS = 45 * 1_000;
const MAINTENANCE_RETRY_BASE_MS = 60 * 1_000;
const MAINTENANCE_RETRY_MAX_MS = 60 * 60 * 1_000;
const ABANDONED_RECONCILIATION_INTERVAL_MS = 60 * 60 * 1_000;
const RAW_RECONCILIATION_INTERVAL_MS = 60 * 60 * 1_000;

const failureMessages: Readonly<Record<WorkshopImageErrorCode, string>> = {
  UPLOAD_INTENT_NOT_FOUND: 'The requested image upload does not exist',
  UPLOAD_INTENT_EXPIRED: 'The image upload has expired',
  UPLOAD_INTENT_STATE_CONFLICT: 'The image upload is not in the required state',
  UPLOAD_DECLARED_SIZE_MISMATCH: 'The uploaded image size does not match its declaration',
  PRIVATE_BLOB_QUOTA_EXCEEDED: 'The publisher private image quota would be exceeded',
  QUARANTINE_OBJECT_NOT_FOUND: 'The uploaded quarantine image does not exist',
  SOURCE_SIZE_EXCEEDED: 'The source image exceeds the upload size limit',
  SOURCE_MEDIA_TYPE_UNSUPPORTED: 'The source image media type is not supported',
  SOURCE_MEDIA_TYPE_MISMATCH: 'The source image media type does not match its bytes',
  SOURCE_ANIMATION_NOT_ALLOWED: 'Animated source images are not supported',
  SOURCE_DIMENSIONS_INVALID: 'The source image dimensions are invalid',
  SOURCE_PIXEL_LIMIT_EXCEEDED: 'The source image pixel count is too large',
  SOURCE_EDGE_LIMIT_EXCEEDED: 'The source image edge is too large',
  SOURCE_DECODE_FAILED: 'The source image could not be decoded',
  NORMALIZED_SIZE_EXCEEDED: 'The normalized image exceeds the size limit',
  NORMALIZATION_CAPACITY_EXCEEDED: 'Image normalization capacity is temporarily exhausted',
  NORMALIZATION_FAILED: 'The image could not be normalized safely',
  PRIVATE_IMAGE_NOT_FOUND: 'The requested private image does not exist',
  PRIVATE_IMAGE_NOT_AVAILABLE: 'The requested private image is not available',
  ASSET_NOT_FOUND: 'The requested Workshop asset does not exist',
  ASSET_PATH_CONFLICT: 'The Workshop asset path is already in use',
  UPLOAD_PURPOSE_MISMATCH: 'The image upload purpose does not match its asset path',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
};

const DETERMINISTIC_NORMALIZATION_FAILURE_CODES: ReadonlySet<WorkshopImageErrorCode> = new Set([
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
]);

function normalizationPeakReservationBytes(declaredByteLength: number): number {
  return declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
}

export type WorkshopImageTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

export type WorkshopImageClock = () => Date;
export type WorkshopImageIdGenerator = () => string;
export type WorkshopImageNormalizer = (
  input: NormalizeWorkshopImageInput,
  options?: NormalizeWorkshopImageOptions,
) => Promise<NormalizedWorkshopImage>;
export type WorkshopDeferredTaskScheduler = (
  task: () => Promise<void>,
) => void;
export type WorkshopCleanupOutboxDeferrer = (outboxId: string) => void;

const unavailableImageNormalizer: WorkshopImageNormalizer = async () => {
  throw new WorkshopImageError(
    'NORMALIZATION_FAILED',
    'Image normalization runtime is unavailable',
  );
};

export type WorkshopImagePreviewRead = Readonly<{
  stream: ReadableStream<Uint8Array>;
  metadata: Readonly<{
    size: number;
    etag: string;
  }>;
}>;

type ImagePreviewDescriptor = Readonly<{
  pathname: ServerOwnedBlobPathname;
  blobId: string;
  sha256: string;
  mimeType: 'image/webp';
  byteLength: number;
  etag: string;
}>;

type ImagePreviewFailureCode = 'PRIVATE_IMAGE_NOT_AVAILABLE' | 'ASSET_NOT_FOUND';

/** Streams views over the one verified buffer without another full-byte copy. */
function streamVerifiedImageBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  const chunkSize = 64 * 1024;
  let offset = 0;

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      const nextOffset = Math.min(offset + chunkSize, bytes.byteLength);
      controller.enqueue(bytes.subarray(offset, nextOffset));
      offset = nextOffset;
    },
  }, { highWaterMark: 0 });
}

function previewFailure(
  code: ImagePreviewFailureCode,
  message: string,
): WorkshopImageError {
  return new WorkshopImageError(code, message);
}

async function openVerifiedImagePreview(
  store: WorkshopBlobStorePort,
  descriptor: ImagePreviewDescriptor,
  failureCode: ImagePreviewFailureCode,
  operationOptions?: WorkshopBlobOperationOptions,
): Promise<WorkshopImagePreviewRead> {
  const unavailableMessage = failureCode === 'ASSET_NOT_FOUND'
    ? 'The requested Workshop asset is not available'
    : 'The requested private image is not available';
  if (
    descriptor.mimeType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
    || !/^[0-9a-f]{64}$/u.test(descriptor.sha256)
    || descriptor.blobId !== `sha256:${descriptor.sha256}`
    || !Number.isSafeInteger(descriptor.byteLength)
    || descriptor.byteLength <= 0
    || descriptor.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
  ) {
    throw previewFailure(failureCode, unavailableMessage);
  }

  const image = await store.get(descriptor.pathname, operationOptions);
  if (!image) throw previewFailure(failureCode, unavailableMessage);
  if (
    image.metadata.pathname !== descriptor.pathname
    || image.metadata.contentType !== descriptor.mimeType
    || image.metadata.size !== descriptor.byteLength
    || image.metadata.etag !== descriptor.etag
  ) {
    await image.stream.cancel();
    throw previewFailure(failureCode, unavailableMessage);
  }

  const bytes = await readWorkshopBlobWithinLimit(image, descriptor.byteLength);
  if (createHash('sha256').update(bytes).digest('hex') !== descriptor.sha256) {
    throw previewFailure(failureCode, unavailableMessage);
  }
  return Object.freeze({
    stream: streamVerifiedImageBytes(bytes),
    metadata: Object.freeze({ size: descriptor.byteLength, etag: descriptor.etag }),
  });
}

export type WorkshopImageAssetService<Transaction> = Readonly<{
  prepareUpload: (command: unknown) => PreparedWorkshopImageUpload;
  projectUploadReservation: (
    intent: PersistedUploadIntent,
  ) => WorkshopImageUploadReservation;
  reserveUpload: (
    actor: WorkshopActor,
    transaction: Transaction,
    prepared: PreparedWorkshopImageUpload,
  ) => Promise<PersistedUploadReservation>;
  beginUpload: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopBegunImageUploadMutation>;
  cancelUpload: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<CancelledImageUploadV1>;
  authorizeUpload: (
    actor: WorkshopActor,
    transaction: Transaction,
    input: Readonly<{ requestedPathname: string; uploadIntentId: string }>,
  ) => Promise<WorkshopClientUploadPolicy>;
  recordUploadCallback: (
    input: Readonly<{ uploadIntentId: string }>,
  ) => Promise<void>;
  claimNormalization: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<NormalizeImageClaim | ReadyImageClaim | ReservedImageClaim>;
  reconcileReservedUpload: (
    claim: ReservedImageClaim,
    options?: WorkshopBlobOperationOptions,
  ) => Promise<void>;
  completeNormalization: (
    claim: NormalizeImageClaim | ReadyImageClaim,
    options?: WorkshopBlobOperationOptions,
  ) => Promise<NormalizedImageUploadV2>;
  attachImage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopAttachedImageMutation>;
  getPreviewDescriptor: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<PrivateImagePreviewDescriptor>;
  getDraftAssetPreviewDescriptor: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<DraftAssetPreviewDescriptor>;
  openPreview: (
    descriptor: PrivateImagePreviewDescriptor,
    options?: WorkshopBlobOperationOptions,
  ) => Promise<WorkshopImagePreviewRead>;
  openDraftAssetPreview: (
    descriptor: DraftAssetPreviewDescriptor,
    options?: WorkshopBlobOperationOptions,
  ) => Promise<WorkshopImagePreviewRead>;
  runExpiryCleanup: (uploadIntentId: string) => Promise<WorkshopImageCleanupResult>;
  runGcCleanup: (privateObjectId: string) => Promise<WorkshopImageCleanupResult>;
}>;

export type WorkshopBegunImageUploadMutation = BegunImageUploadV2 & Readonly<{
  expiryOutboxId: string | null;
}>;

export type WorkshopAttachedImageMutation = AttachedNormalizedImageV2 & Readonly<{
  gcOutboxId: string | null;
}>;

export type WorkshopImageCleanupResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>
  | Readonly<{
      status: 'retryable';
      retryAt: Date;
      reason: 'continuation' | 'provider_failure';
    }>;

export type WorkshopImageUploadReservation = Readonly<{
  response: BegunImageUploadV2;
  uploadPolicy: WorkshopClientUploadPolicy;
}>;

export type PreparedWorkshopImageUpload = Readonly<{
  sourceMediaType?: WorkshopSourceImageMediaType;
  record: Omit<BeginImageUploadRecord, 'actor'>;
  reservation: WorkshopImageUploadReservation;
}>;

export type CreateWorkshopImageAssetServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopImageAssetPersistence<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  runTransaction: WorkshopImageTransactionRunner<Transaction>;
  uploadCallbackUrl: string;
  normalizeImage?: WorkshopImageNormalizer;
  /** Runtime lifecycle seam for opportunistic work that must not delay the response. */
  deferTask?: WorkshopDeferredTaskScheduler;
  /** Commit-aware Queue handoff seam; production binds the shared Outbox publisher. */
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
  /** Test seam; production uses the fixed 45-second provider deadline. */
  maintenanceItemTimeoutMs?: number;
  /** Test seam; production uses the fixed total Sharp compute deadline. */
  normalizationComputeTimeoutMs?: number;
}>;

function unwrap<Value>(result: WorkshopImagePersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new WorkshopImageError(result.code, failureMessages[result.code]);
}

function requireMaintenanceItemTimeout(timeoutMs: number): number {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAINTENANCE_ITEM_TIMEOUT_MS) {
    throw new RangeError(
      `Maintenance item timeout must be between 1 and ${MAINTENANCE_ITEM_TIMEOUT_MS}`,
    );
  }
  return timeoutMs;
}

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

function maintenanceRetryAt(failedAt: Date, attemptCount: number): Date {
  const exponent = Math.max(0, Math.min(attemptCount - 1, 30));
  const delay = Math.min(
    MAINTENANCE_RETRY_BASE_MS * (2 ** exponent),
    MAINTENANCE_RETRY_MAX_MS,
  );
  return new Date(failedAt.getTime() + delay);
}

function sameNormalizedMetadata(
  left: NormalizedPrivateImageMetadata,
  right: NormalizedPrivateImageMetadata,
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
  metadata: NormalizedPrivateImageMetadata,
): NormalizedImageUploadV2 {
  return normalizedImageUploadSchemaV2.parse({
    schemaVersion: 2,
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

function asAssetId(generateId: WorkshopImageIdGenerator): AssetId {
  return assetIdSchema.parse(`asset_${generateId()}`);
}

function requireUploadCallbackUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('Workshop image upload callback URL must be absolute');
  }
  const loopback = url.hostname === 'localhost'
    || url.hostname === '127.0.0.1'
    || url.hostname === '[::1]';
  if (
    url.pathname !== '/workshop/api/internal/blob/upload-completed'
    || url.search !== ''
    || url.hash !== ''
    || url.username !== ''
    || url.password !== ''
    || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
  ) {
    throw new TypeError('Workshop image upload callback URL is not trusted');
  }
  return url.toString();
}

function attachMutationFingerprint(input: Readonly<{
  draftId: string;
  uploadIntentId: string;
  expectedRevision: number;
  operation:
    | Readonly<{ kind: 'create'; label: string; path: string }>
    | Readonly<{ kind: 'replace'; assetId: string }>;
}>): string {
  const operation = input.operation.kind === 'create'
    ? {
        kind: input.operation.kind,
        label: input.operation.label,
        path: input.operation.path,
      }
    : { kind: input.operation.kind, assetId: input.operation.assetId };
  return createHash('sha256').update(JSON.stringify({
    draftId: input.draftId,
    uploadIntentId: input.uploadIntentId,
    expectedRevision: input.expectedRevision,
    operation,
  })).digest('hex');
}

export function createWorkshopImageAssetService<Transaction>(
  options: CreateWorkshopImageAssetServiceOptions<Transaction>,
): WorkshopImageAssetService<Transaction> {
  const {
    persistence,
    blobPlatform,
    runTransaction,
    uploadCallbackUrl: rawUploadCallbackUrl,
    normalizeImage = unavailableImageNormalizer,
    deferTask,
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
    maintenanceItemTimeoutMs: rawMaintenanceItemTimeoutMs = MAINTENANCE_ITEM_TIMEOUT_MS,
    normalizationComputeTimeoutMs: rawNormalizationComputeTimeoutMs =
      WORKSHOP_IMAGE_NORMALIZATION_COMPUTE_DEADLINE_MS,
  } = options;
  const uploadCallbackUrl = requireUploadCallbackUrl(rawUploadCallbackUrl);
  const maintenanceItemTimeoutMs = requireMaintenanceItemTimeout(rawMaintenanceItemTimeoutMs);
  const normalizationComputeTimeoutMs = requireNormalizationComputeTimeout(
    rawNormalizationComputeTimeoutMs,
  );

  function deferCommittedCleanupOutbox(outboxId: string | null): void {
    if (outboxId === null || deferCleanupOutbox === undefined) return;
    try {
      deferCleanupOutbox(outboxId);
    } catch {
      // A lifecycle adapter failure cannot replace the already committed domain result.
    }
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
      );
    }
    return Object.freeze({ url: stored.metadata.url, etag: stored.metadata.etag });
  }

  async function deleteBlobAndConfirm(pathname: Parameters<
    WorkshopBlobPlatformPort['privateStore']['delete']
  >[0], signal?: AbortSignal): Promise<void> {
    await blobPlatform.privateStore.delete(pathname, { signal });
    if (await blobPlatform.privateStore.head(pathname, { signal })) {
      throw new WorkshopImageError(
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        'Workshop Blob deletion could not be verified',
      );
    }
  }

  async function cleanupRawAfterNormalization(
    pathname: Parameters<WorkshopBlobPlatformPort['privateStore']['delete']>[0],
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
      );
    }

    operationOptions?.signal?.throwIfAborted();
    // No canonical write may start unless this worker still owns an unexpired lease.
    // Blob operations are bounded below the renewed lease duration by the adapter.
    await renewNormalizationLease(claim);
    let written: Awaited<ReturnType<WorkshopBlobPlatformPort['privateStore']['put']>>;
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
      purpose: claim.purpose,
    }, {
      signal: readOptions.signal,
      timeoutMs: normalizationComputeTimeoutMs,
    });
  }

  async function persistDeterministicNormalizationFailure(
    claim: NormalizeImageClaim,
    error: WorkshopImageError,
  ): Promise<void> {
    // Revoke this exact worker's lease before any destructive Blob operation. If a
    // newer worker owns the intent, the CAS fails and the stale worker stops here.
    const failed = unwrap(await runTransaction((transaction) => persistence.failNormalization(
      transaction,
      { claim, failureCode: error.code, failedAt: now(), gcOutboxId: generateId() },
    )));
    deferCommittedCleanupOutbox(failed.gcOutboxId);
    // Raw cleanup is deliberately deferred to the leased maintenance path. This
    // worker no longer owns a normalization lease after failNormalization commits.
  }

  function imageUploadPolicy(
    intent: Readonly<{
      uploadIntentId: string;
      quarantinePathname: ServerOwnedBlobPathname;
      declaredByteLength: number;
      uploadTokenExpiresAt: Date;
    }>,
  ): WorkshopClientUploadPolicy {
    return Object.freeze({
      pathname: intent.quarantinePathname,
      allowedContentTypes: WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
      maximumSizeInBytes: intent.declaredByteLength,
      validUntil: intent.uploadTokenExpiresAt.getTime(),
      tokenPayload: intent.uploadIntentId,
      callbackUrl: uploadCallbackUrl,
    });
  }

  function imageUploadReservation(
    intent: Readonly<{
      uploadIntentId: string;
      quarantinePathname: ServerOwnedBlobPathname;
      declaredByteLength: number;
      uploadTokenExpiresAt: Date;
      expiresAt: Date;
    }>,
  ): WorkshopImageUploadReservation {
    return Object.freeze({
      response: begunImageUploadSchemaV2.parse({
        schemaVersion: 2,
        data: {
          uploadIntentId: intent.uploadIntentId,
          serverChosenUploadPathname: intent.quarantinePathname,
          status: 'reserved',
          expiresAt: intent.expiresAt.toISOString(),
          maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
          allowedMediaTypes: WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
        },
      }),
      uploadPolicy: imageUploadPolicy(intent),
    });
  }

  function prepareUpload(rawCommand: unknown): PreparedWorkshopImageUpload {
    const command = beginImageUploadCommandCodec.decode(rawCommand);
    const createdAt = now();
    const uploadIntentId = generateId();
    const record = Object.freeze({
      environment: blobPlatform.environment,
      draftId: command.data.draftId,
      clientRequestId: command.data.clientRequestId,
      declaredByteLength: command.data.declaredByteLength,
      purpose: command.data.purpose,
      uploadIntentId,
      privateObjectId: generateId(),
      quarantinePathname: buildQuarantineBlobPathname({ uploadIntentId }),
      reservedBytes: normalizationPeakReservationBytes(command.data.declaredByteLength),
      createdAt,
      uploadTokenExpiresAt: new Date(createdAt.getTime() + CLIENT_UPLOAD_TOKEN_TTL_MS),
      expiresAt: new Date(createdAt.getTime() + WORKSHOP_QUARANTINE_TTL_MS),
      expiryOutboxId: generateId(),
    });
    return Object.freeze({
      ...(command.data.declaredMediaType === undefined
        ? {}
        : { sourceMediaType: command.data.declaredMediaType }),
      record,
      reservation: imageUploadReservation(record),
    });
  }

  async function reserveUpload(
    actor: WorkshopActor,
    transaction: Transaction,
    prepared: PreparedWorkshopImageUpload,
  ): Promise<PersistedUploadReservation> {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    return unwrap(await persistence.beginUpload(transaction, {
      ...prepared.record,
      actor,
    }));
  }

  return Object.freeze({
    prepareUpload,
    projectUploadReservation: imageUploadReservation,
    reserveUpload,
    async beginUpload(actor, transaction, rawCommand) {
      const prepared = prepareUpload(rawCommand);
      const persisted = await reserveUpload(actor, transaction, prepared);
      const response = (persisted.intent.uploadIntentId === prepared.record.uploadIntentId
        ? prepared.reservation
        : imageUploadReservation(persisted.intent)).response;
      return Object.freeze({
        ...response,
        expiryOutboxId: persisted.expiryOutboxId,
      });
    },

    async authorizeUpload(actor, transaction, input) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const intent = unwrap(await persistence.authorizeUpload(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: input.uploadIntentId,
        requestedPathname: input.requestedPathname,
        now: now(),
      }));
      return imageUploadPolicy(intent);
    },

    async cancelUpload(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = cancelImageUploadCommandSchemaV1.parse(rawCommand);
      const cancelled = unwrap(await persistence.cancelUpload(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: command.data.uploadIntentId,
        cancelledAt: now(),
      }));
      return cancelledImageUploadSchemaV1.parse({
        schemaVersion: 1,
        data: {
          uploadIntentId: cancelled.uploadIntentId,
          status: 'cancellation_requested',
          reservationReleaseAfter: cancelled.reservationReleaseAfter.toISOString(),
        },
      });
    },

    async recordUploadCallback({ uploadIntentId }) {
      const descriptor = unwrap(await runTransaction((transaction) => (
        persistence.getUploadCallbackDescriptor(
          transaction,
          blobPlatform.environment,
          uploadIntentId,
        )
      )));
      const metadata = await inspectUploadedQuarantine(descriptor);
      if (!metadata) {
        if (descriptor.rawReconciledAt !== null) return;
        throw new WorkshopImageError(
          'QUARANTINE_OBJECT_NOT_FOUND',
          'The signed upload callback has no quarantine object',
        );
      }
      if (descriptor.rawReconciledAt !== null) {
        // A post-horizon callback is only a delayed notification under the Blob
        // request-lifetime contract. If bytes nevertheless exist, synchronously
        // close that provider invariant breach without reopening released quota.
        await deleteBlobAndConfirm(descriptor.quarantinePathname);
        return;
      }
      unwrap(await runTransaction((transaction) => persistence.recordUploadCallback(
        transaction,
        {
          environment: blobPlatform.environment,
          uploadIntentId,
          metadata,
          uploadedAt: now(),
        },
      )));
    },

    async claimNormalization(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = normalizeImageUploadCommandCodec.decode(rawCommand);
      const claimedAt = now();
      return unwrap(await persistence.claimNormalization(transaction, {
        actor,
        environment: blobPlatform.environment,
        uploadIntentId: command.data.uploadIntentId,
        leaseId: generateId(),
        claimedAt,
        leaseExpiresAt: new Date(claimedAt.getTime() + NORMALIZATION_LEASE_MS),
      }));
    },

    async reconcileReservedUpload(claim, operationOptions) {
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
    },

    async completeNormalization(claim, operationOptions) {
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
            && DETERMINISTIC_NORMALIZATION_FAILURE_CODES.has(error.code)
          ) {
            await persistDeterministicNormalizationFailure(claim, error);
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
        deferCommittedCleanupOutbox(finalized.gcOutboxId);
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
    },

    async attachImage(actor, transaction, rawCommand) {
      requireWorkshopCapability(actor, 'edit_owned_mod');
      const command = attachNormalizedImageCommandCodec.decode(rawCommand);
      const mutationFingerprint = attachMutationFingerprint(command.data);
      const operation = command.data.operation.kind === 'create'
        ? {
            ...command.data.operation,
            assetId: asAssetId(generateId),
          }
        : command.data.operation;
      const persisted = unwrap(await persistence.attachImage(transaction, {
        actor,
        environment: blobPlatform.environment,
        draftId: command.data.draftId,
        uploadIntentId: command.data.uploadIntentId,
        expectedRevision: command.data.expectedRevision,
        operation,
        mutationFingerprint,
        attachedAt: now(),
        gcOutboxId: generateId(),
      }));
      return Object.freeze({
        ...attachedNormalizedImageSchemaV2.parse({
          schemaVersion: 2,
          data: { ...persisted.attachment, status: 'attached' },
        }),
        gcOutboxId: persisted.gcOutboxId,
      });
    },

    async getPreviewDescriptor(actor, transaction, rawCommand) {
      const command = getPrivateImagePreviewCommandSchemaV1.parse(rawCommand);
      return unwrap(await persistence.getPreviewDescriptor(transaction, {
        actor,
        environment: blobPlatform.environment,
        privateObjectId: command.data.privateObjectId,
      }));
    },

    async getDraftAssetPreviewDescriptor(actor, transaction, rawCommand) {
      const command = getDraftAssetPreviewCommandSchemaV1.parse(rawCommand);
      return unwrap(await persistence.getDraftAssetPreviewDescriptor(transaction, {
        actor,
        environment: blobPlatform.environment,
        draftId: command.data.draftId,
        assetId: command.data.assetId,
      }));
    },

    async openPreview(descriptor, operationOptions) {
      return openVerifiedImagePreview(
        blobPlatform.privateStore,
        descriptor,
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        operationOptions,
      );
    },

    async openDraftAssetPreview(descriptor, operationOptions) {
      const store = descriptor.store === 'private'
        ? blobPlatform.privateStore
        : blobPlatform.publicStore;
      return openVerifiedImagePreview(
        store,
        descriptor,
        'ASSET_NOT_FOUND',
        operationOptions,
      );
    },

    async runExpiryCleanup(uploadIntentId) {
      const claimedAt = now();
      const cleanupLeaseId = generateId();
      const claimResult = await runTransaction((transaction) => (
        persistence.claimExpiredUpload(transaction, {
          environment: blobPlatform.environment,
          uploadIntentId,
          now: claimedAt,
          cleanupLeaseId,
          cleanupLeaseExpiresAt: new Date(
            claimedAt.getTime() + EXPIRED_UPLOAD_CLEANUP_LEASE_MS,
          ),
          gcOutboxId: generateId(),
        })
      ));
      if ('gcOutboxId' in claimResult) {
        deferCommittedCleanupOutbox(claimResult.gcOutboxId);
      }
      if (claimResult.status !== 'claimed') {
        return claimResult.status === 'completed'
          ? Object.freeze({ status: 'completed' as const })
          : claimResult;
      }

      const candidate = claimResult.cleanup;
      const signal = AbortSignal.timeout(maintenanceItemTimeoutMs);
      try {
        await deleteBlobAndConfirm(candidate.quarantinePathname, signal);
      } catch (providerError) {
        const failedAt = now();
        const settlement = await runTransaction((transaction) => persistence.failExpiredUpload(
          transaction,
          {
            uploadIntentId: candidate.uploadIntentId,
            cleanupLeaseId: candidate.cleanupLeaseId,
            failureCode: 'BLOB_DELETE_FAILED',
            failedAt,
            nextAttemptAt: maintenanceRetryAt(
              failedAt,
              candidate.cleanupAttemptCount,
            ),
          },
        ));
        if (settlement === null || settlement.status !== 'retryable') {
          throw providerError;
        }
        return Object.freeze({
          status: 'retryable' as const,
          retryAt: settlement.retryAt,
          reason: 'provider_failure' as const,
        });
      }

      const completedAt = now();
      const settlement = await runTransaction((transaction) => persistence.completeExpiredUpload(
        transaction,
        {
          uploadIntentId: candidate.uploadIntentId,
          cleanupLeaseId: candidate.cleanupLeaseId,
          completedAt,
          nextAttemptAt: new Date(
            completedAt.getTime() + RAW_RECONCILIATION_INTERVAL_MS,
          ),
        },
      ));
      if (settlement === null) {
        throw new Error('Workshop upload expiry settlement is uncertain');
      }
      return settlement.status === 'completed'
        ? settlement
        : Object.freeze({
            status: 'retryable' as const,
            retryAt: settlement.retryAt,
            reason: 'continuation' as const,
          });
    },

    async runGcCleanup(privateObjectId) {
      const claimedAt = now();
      const leaseId = generateId();
      const claimResult = await runTransaction((transaction) => persistence.claimPrivateImageGc(
        transaction,
        {
          environment: blobPlatform.environment,
          privateObjectId,
          now: claimedAt,
          leaseId,
          leaseExpiresAt: new Date(claimedAt.getTime() + PRIVATE_IMAGE_GC_LEASE_MS),
        },
      ));
      if (claimResult.status !== 'claimed') return claimResult;

      const candidate = claimResult.cleanup;
      const signal = AbortSignal.timeout(maintenanceItemTimeoutMs);
      try {
        await deleteBlobAndConfirm(candidate.pathname, signal);
      } catch (providerError) {
        const failedAt = now();
        const settlement = await runTransaction((transaction) => persistence.failPrivateImageGc(
          transaction,
          {
            privateObjectId: candidate.privateObjectId,
            leaseId: candidate.leaseId,
            failureCode: 'BLOB_DELETE_FAILED',
            failedAt,
            nextAttemptAt: maintenanceRetryAt(
              failedAt,
              candidate.deleteAttemptCount,
            ),
          },
        ));
        if (settlement === null || settlement.status !== 'retryable') {
          throw providerError;
        }
        return Object.freeze({
          status: 'retryable' as const,
          retryAt: settlement.retryAt,
          reason: 'provider_failure' as const,
        });
      }

      const completedAt = now();
      const settlement = await runTransaction((transaction) => persistence.completePrivateImageGc(
        transaction,
        {
          privateObjectId: candidate.privateObjectId,
          leaseId: candidate.leaseId,
          completedAt,
          nextAttemptAt: new Date(
            completedAt.getTime() + ABANDONED_RECONCILIATION_INTERVAL_MS,
          ),
        },
      ));
      if (settlement === null) {
        throw new Error('Workshop private image GC settlement is uncertain');
      }
      return settlement.status === 'completed'
        ? settlement
        : Object.freeze({
            status: 'retryable' as const,
            retryAt: settlement.retryAt,
            reason: 'continuation' as const,
          });
    },
  });
}
