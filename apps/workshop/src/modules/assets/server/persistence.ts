import 'server-only';

import type {
  NormalizedPrivateImageMetadata,
  WorkshopImageErrorCode,
  WorkshopImageUploadPurpose,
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
  purpose: WorkshopImageUploadPurpose;
  declaredByteLength: number;
  reservedBytes: number;
  uploadTokenExpiresAt: Date;
  expiresAt: Date;
}>;

export type BeginImageUploadRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  draftId: string;
  clientRequestId: string;
  declaredByteLength: number;
  purpose: WorkshopImageUploadPurpose;
  uploadIntentId: string;
  privateObjectId: string;
  quarantinePathname: ServerOwnedBlobPathname;
  reservedBytes: number;
  createdAt: Date;
  uploadTokenExpiresAt: Date;
  expiresAt: Date;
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
  metadata: NormalizedPrivateImageMetadata;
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
  purpose: WorkshopImageUploadPurpose;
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
  metadata: NormalizedPrivateImageMetadata;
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
  metadata: NormalizedPrivateImageMetadata;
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
  metadata: NormalizedPrivateImageMetadata;
  blobUrl: string;
  etag: string;
  completedAt: Date;
}>;

export type FailImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  failureCode: WorkshopImageErrorCode;
  failedAt: Date;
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
}>;

export type AttachedImage = Readonly<{
  draftId: string;
  assetId: string;
  revision: number;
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
  cleanupLeaseId: string | null;
  cleanupAttemptCount: number;
  ownerProfileId: string;
  quarantinePathname: ServerOwnedBlobPathname;
  privateObject: Readonly<{
    privateObjectId: string;
    state: 'planned' | 'active' | 'pending_delete' | 'deleted' | 'abandoning' | 'abandoned';
    pathname: ServerOwnedBlobPathname;
  }> | null;
}>;

export type ClaimExpiredUploadsRecord = Readonly<{
  environment: 'preview' | 'production';
  now: Date;
  cleanupLeaseId: string;
  cleanupLeaseExpiresAt: Date;
  limit: number;
}>;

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
  now: Date;
  orphanedBefore: Date;
  abandoningBefore: Date;
  leaseId: string;
  leaseExpiresAt: Date;
  limit: number;
}>;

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

export interface WorkshopImageAssetPersistence<Transaction> {
  beginUpload(
    transaction: Transaction,
    record: BeginImageUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedUploadIntent>>;
  authorizeUpload(
    transaction: Transaction,
    record: AuthorizeImageUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedUploadIntent>>;
  cancelUpload(
    transaction: Transaction,
    record: CancelImageUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<CancelledImageUpload>>;
  getUploadCallbackDescriptor(
    transaction: Transaction,
    environment: 'preview' | 'production',
    uploadIntentId: string,
  ): Promise<WorkshopImagePersistenceResult<UploadCallbackDescriptor>>;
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
  ): Promise<WorkshopImagePersistenceResult<NormalizedPrivateImageMetadata>>;
  failNormalization(
    transaction: Transaction,
    record: FailImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<void>>;
  attachImage(
    transaction: Transaction,
    record: AttachImageRecord,
  ): Promise<WorkshopImagePersistenceResult<AttachedImage>>;
  getPreviewDescriptor(
    transaction: Transaction,
    record: GetPrivateImagePreviewRecord,
  ): Promise<WorkshopImagePersistenceResult<PrivateImagePreviewDescriptor>>;
  getDraftAssetPreviewDescriptor(
    transaction: Transaction,
    record: GetDraftAssetPreviewRecord,
  ): Promise<WorkshopImagePersistenceResult<DraftAssetPreviewDescriptor>>;
  claimExpiredUploads(
    transaction: Transaction,
    record: ClaimExpiredUploadsRecord,
  ): Promise<readonly ExpiredUploadCleanup[]>;
  completeExpiredUpload(
    transaction: Transaction,
    record: CompleteExpiredUploadRecord,
  ): Promise<boolean>;
  failExpiredUpload(
    transaction: Transaction,
    record: FailExpiredUploadRecord,
  ): Promise<boolean>;
  claimPrivateImageGc(
    transaction: Transaction,
    record: ClaimPrivateImageGcRecord,
  ): Promise<readonly PrivateImageGcClaim[]>;
  completePrivateImageGc(
    transaction: Transaction,
    record: CompletePrivateImageGcRecord,
  ): Promise<boolean>;
  failPrivateImageGc(
    transaction: Transaction,
    record: FailPrivateImageGcRecord,
  ): Promise<boolean>;
}
