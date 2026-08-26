import 'server-only';

import type {
  NormalizedPrivateImageMetadataV1,
  WorkshopImageErrorCode,
  WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { ServerOwnedBlobPathname } from '@/platform/blob';

export type WorkshopImagePersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopImageErrorCode;
}>;

export type WorkshopImagePersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type WorkshopImagePersistenceResult<Value> =
  | WorkshopImagePersistenceSuccess<Value>
  | WorkshopImagePersistenceFailure;

export type PersistedUploadIntent = Readonly<{
  uploadIntentId: string;
  privateObjectId: string;
  ownerProfileId: string;
  packageRecordId: string;
  draftId: string;
  environment: 'preview' | 'production';
  quarantinePathname: ServerOwnedBlobPathname;
  declaredByteLength: number;
  reservedBytes: number;
  uploadTokenExpiresAt: Date;
  expiresAt: Date;
}>;

export type PersistedUploadReservation = Readonly<{
  intent: PersistedUploadIntent;
  /** Present only when this transaction created the first durable expiry handoff. */
  expiryOutboxId: string | null;
}>;

export type BeginImageUploadRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  draftId: string;
  clientRequestId: string;
  declaredByteLength: number;
  uploadIntentId: string;
  privateObjectId: string;
  quarantinePathname: ServerOwnedBlobPathname;
  reservedBytes: number;
  createdAt: Date;
  uploadTokenExpiresAt: Date;
  expiresAt: Date;
  expiryOutboxId: string;
}>;

export type AuthorizeImageUploadRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  requestedPathname: string;
  now: Date;
}>;

export type CancelImageUploadRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  cancelledAt: Date;
}>;

export type CancelledImageUpload = Readonly<{
  uploadIntentId: string;
  reservationReleaseAfter: Date;
}>;

export type UploadCallbackDescriptor = PersistedUploadIntent & Readonly<{
  state: 'reserved' | 'uploaded' | 'processing' | 'ready' | 'attached' | 'failed' | 'expired';
  uploadedByteLength: number | null;
  uploadedContentType: WorkshopSourceImageMediaType | null;
  uploadedEtag: string | null;
  rawReconciledAt: Date | null;
}>;

export type UploadedImageObjectMetadata = Readonly<{
  pathname: string;
  byteLength: number;
  contentType: WorkshopSourceImageMediaType;
  etag: string;
}>;

export type RecordUploadCallbackRecord = Readonly<{
  environment: 'preview' | 'production';
  uploadIntentId: string;
  metadata: UploadedImageObjectMetadata;
  uploadedAt: Date;
}>;

export type PersistedPrivateImageObject = Readonly<{
  privateObjectId: string;
  sourceUploadIntentId: string;
  ownerProfileId: string;
  packageRecordId: string;
  environment: 'preview' | 'production';
  state: 'planned' | 'active' | 'pending_delete' | 'deleted' | 'abandoning' | 'abandoned';
  pathname: ServerOwnedBlobPathname;
  blobUrl: string | null;
  etag: string | null;
  metadata: NormalizedPrivateImageMetadataV1;
  referenceCount: number;
  quotaReleasedAt: Date | null;
}>;

export type NormalizeImageClaim = Readonly<{
  kind: 'claimed';
  uploadIntentId: string;
  leaseId: string;
  ownerProfileId: string;
  packageRecordId: string;
  draftId: string;
  privateObjectId: string;
  environment: 'preview' | 'production';
  quarantinePathname: ServerOwnedBlobPathname;
  declaredByteLength: number;
  uploadedByteLength: number;
  uploadedContentType: WorkshopSourceImageMediaType;
  uploadedEtag: string;
  expiresAt: Date;
  existingObject: PersistedPrivateImageObject | null;
}>;

export type ReservedImageClaim = Readonly<{
  kind: 'reserved';
  uploadIntentId: string;
  environment: 'preview' | 'production';
  quarantinePathname: ServerOwnedBlobPathname;
  declaredByteLength: number;
}>;

export type ReadyImageClaim = Readonly<{
  kind: 'ready';
  uploadIntentId: string;
  metadata: NormalizedPrivateImageMetadataV1;
}>;

export type ClaimImageNormalizationRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  leaseId: string;
  claimedAt: Date;
  leaseExpiresAt: Date;
}>;

export type PlanNormalizedImageRecord = Readonly<{
  claim: NormalizeImageClaim;
  pathname: ServerOwnedBlobPathname;
  metadata: NormalizedPrivateImageMetadataV1;
  plannedAt: Date;
}>;

export type RenewImageNormalizationLeaseRecord = Readonly<{
  claim: NormalizeImageClaim;
  renewedAt: Date;
  leaseExpiresAt: Date;
}>;

export type ReleaseImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  releasedAt: Date;
}>;

export type FinalizeImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  pathname: ServerOwnedBlobPathname;
  metadata: NormalizedPrivateImageMetadataV1;
  blobUrl: string;
  etag: string;
  completedAt: Date;
  gcOutboxId: string;
}>;

export type FinalizedImageNormalization = Readonly<{
  metadata: NormalizedPrivateImageMetadataV1;
  /** The exact GC handoff created with the zero-reference active object. */
  gcOutboxId: string | null;
}>;

export type FailImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  failureCode: WorkshopImageErrorCode;
  failedAt: Date;
  gcOutboxId: string;
}>;

export type FailedImageNormalization = Readonly<{
  /** Present when this transition established an abandoning GC lifecycle. */
  gcOutboxId: string | null;
}>;

export type AttachImageRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  draftId: string;
  uploadIntentId: string;
  expectedRevision: number;
  operation:
    | Readonly<{ kind: 'create'; assetId: string; label: string; path: string }>
    | Readonly<{ kind: 'replace'; assetId: string }>;
  mutationFingerprint: string;
  attachedAt: Date;
  gcOutboxId: string;
}>;

export type AttachedImage = Readonly<{
  draftId: string;
  assetId: string;
  revision: number;
}>;

export type PersistedAttachedImage = Readonly<{
  attachment: AttachedImage;
  /** Present only when replacement left the previous object finally unreferenced. */
  gcOutboxId: string | null;
}>;

export type PrivateImagePreviewDescriptor = Readonly<{
  privateObjectId: string;
  pathname: ServerOwnedBlobPathname;
  blobId: string;
  sha256: string;
  mimeType: 'image/webp';
  width: number;
  height: number;
  byteLength: number;
  etag: string;
}>;

export type GetPrivateImagePreviewRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  privateObjectId: string;
}>;

export type DraftAssetPreviewDescriptor = Readonly<{
  store: 'private' | 'public';
  pathname: ServerOwnedBlobPathname;
  blobId: string;
  sha256: string;
  mimeType: 'image/webp';
  width: number;
  height: number;
  byteLength: number;
  etag: string;
}>;

export type GetDraftAssetPreviewRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  draftId: string;
  assetId: string;
}>;

export type ExpiredUploadCleanup = Readonly<{
  uploadIntentId: string;
  cleanupLeaseId: string;
  cleanupAttemptCount: number;
  ownerProfileId: string;
  quarantinePathname: ServerOwnedBlobPathname;
  privateObject: Readonly<{
    privateObjectId: string;
    state: 'planned' | 'active' | 'pending_delete' | 'deleted' | 'abandoning' | 'abandoned';
    pathname: ServerOwnedBlobPathname;
  }> | null;
}>;

export type ClaimExpiredUploadRecord = Readonly<{
  environment: 'preview' | 'production';
  uploadIntentId: string;
  now: Date;
  cleanupLeaseId: string;
  cleanupLeaseExpiresAt: Date;
  gcOutboxId: string;
}>;

export type WorkshopImageCleanupSettlement =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'retryable'; retryAt: Date }>;

export type ExpiredUploadClaimResult =
  | Readonly<{
      status: 'claimed';
      cleanup: ExpiredUploadCleanup;
      gcOutboxId: string | null;
    }>
  | Readonly<{ status: 'completed'; gcOutboxId: string | null }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>;

export type CompleteExpiredUploadRecord = Readonly<{
  uploadIntentId: string;
  cleanupLeaseId: string;
  completedAt: Date;
  nextAttemptAt: Date;
}>;

export type FailExpiredUploadRecord = Readonly<{
  uploadIntentId: string;
  cleanupLeaseId: string;
  failureCode: string;
  failedAt: Date;
  nextAttemptAt: Date;
}>;

export type PrivateImageGcClaim = Readonly<{
  privateObjectId: string;
  leaseId: string;
  pathname: ServerOwnedBlobPathname;
  state: 'pending_delete' | 'abandoning' | 'abandoned';
  deleteAttemptCount: number;
  pendingDeleteAt: Date;
  reconcileUntilAt: Date | null;
}>;

export type ClaimPrivateImageGcRecord = Readonly<{
  environment: 'preview' | 'production';
  privateObjectId: string;
  now: Date;
  leaseId: string;
  leaseExpiresAt: Date;
}>;

export type PrivateImageGcClaimResult =
  | Readonly<{ status: 'claimed'; cleanup: PrivateImageGcClaim }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>;

export type CompletePrivateImageGcRecord = Readonly<{
  privateObjectId: string;
  leaseId: string;
  completedAt: Date;
  nextAttemptAt: Date;
}>;

export type FailPrivateImageGcRecord = Readonly<{
  privateObjectId: string;
  leaseId: string;
  failureCode: string;
  failedAt: Date;
  nextAttemptAt: Date;
}>;

export interface WorkshopImageUploadPersistence<Transaction> {
  beginUpload(
    transaction: Transaction,
    record: BeginImageUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedUploadReservation>>;
  authorizeUpload(
    transaction: Transaction,
    record: AuthorizeImageUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedUploadIntent>>;
  getUploadCallbackDescriptor(
    transaction: Transaction,
    environment: 'preview' | 'production',
    uploadIntentId: string,
  ): Promise<WorkshopImagePersistenceResult<UploadCallbackDescriptor>>;
  recordUploadCallback(
    transaction: Transaction,
    record: RecordUploadCallbackRecord,
  ): Promise<WorkshopImagePersistenceResult<void>>;
}

export interface WorkshopImageNormalizationPersistence<Transaction> {
  recordUploadCallback(
    transaction: Transaction,
    record: RecordUploadCallbackRecord,
  ): Promise<WorkshopImagePersistenceResult<void>>;
  claimNormalization(
    transaction: Transaction,
    record: ClaimImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<
    NormalizeImageClaim | ReadyImageClaim | ReservedImageClaim
  >>;
  planNormalizedImage(
    transaction: Transaction,
    record: PlanNormalizedImageRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedPrivateImageObject>>;
  renewNormalizationLease(
    transaction: Transaction,
    record: RenewImageNormalizationLeaseRecord,
  ): Promise<WorkshopImagePersistenceResult<void>>;
  releaseNormalization(
    transaction: Transaction,
    record: ReleaseImageNormalizationRecord,
  ): Promise<void>;
  finalizeNormalization(
    transaction: Transaction,
    record: FinalizeImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<FinalizedImageNormalization>>;
  failNormalization(
    transaction: Transaction,
    record: FailImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<FailedImageNormalization>>;
}

export interface WorkshopImageAttachmentPersistence<Transaction> {
  cancelUpload(
    transaction: Transaction,
    record: CancelImageUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<CancelledImageUpload>>;
  attachImage(
    transaction: Transaction,
    record: AttachImageRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedAttachedImage>>;
}

export interface WorkshopImagePreviewPersistence<Transaction> {
  getPreviewDescriptor(
    transaction: Transaction,
    record: GetPrivateImagePreviewRecord,
  ): Promise<WorkshopImagePersistenceResult<PrivateImagePreviewDescriptor>>;
  getDraftAssetPreviewDescriptor(
    transaction: Transaction,
    record: GetDraftAssetPreviewRecord,
  ): Promise<WorkshopImagePersistenceResult<DraftAssetPreviewDescriptor>>;
}

export interface WorkshopImageMaintenancePersistence<Transaction> {
  claimExpiredUpload(
    transaction: Transaction,
    record: ClaimExpiredUploadRecord,
  ): Promise<ExpiredUploadClaimResult>;
  completeExpiredUpload(
    transaction: Transaction,
    record: CompleteExpiredUploadRecord,
  ): Promise<WorkshopImageCleanupSettlement | null>;
  failExpiredUpload(
    transaction: Transaction,
    record: FailExpiredUploadRecord,
  ): Promise<WorkshopImageCleanupSettlement | null>;
  claimPrivateImageGc(
    transaction: Transaction,
    record: ClaimPrivateImageGcRecord,
  ): Promise<PrivateImageGcClaimResult>;
  completePrivateImageGc(
    transaction: Transaction,
    record: CompletePrivateImageGcRecord,
  ): Promise<WorkshopImageCleanupSettlement | null>;
  failPrivateImageGc(
    transaction: Transaction,
    record: FailPrivateImageGcRecord,
  ): Promise<WorkshopImageCleanupSettlement | null>;
}
