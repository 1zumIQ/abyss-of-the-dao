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
  declaredByteLength: number;
  declaredMediaType: WorkshopSourceImageMediaType;
  reservedBytes: number;
  uploadDeadlineAt: Date;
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
  declaredMediaType: WorkshopSourceImageMediaType;
  uploadIntentId: string;
  privateObjectId: string;
  reservedBytes: number;
  createdAt: Date;
  uploadDeadlineAt: Date;
  expiryOutboxId: string;
}>;

export type CancelImageUploadRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  cancelledAt: Date;
  gcOutboxId: string;
}>;

export type CancelledImageUpload = Readonly<{
  uploadIntentId: string;
  gcOutboxId: string | null;
}>;

export type PersistedPrivateImageObject = Readonly<{
  privateObjectId: string;
  sourceUploadIntentId: string;
  ownerProfileId: string;
  packageRecordId: string;
  environment: 'preview' | 'production';
  state: 'planned' | 'active' | 'pending_delete' | 'deleted';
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
  declaredByteLength: number;
  declaredMediaType: WorkshopSourceImageMediaType;
  uploadDeadlineAt: Date;
}>;

export type NormalizeImageAdmission = Readonly<{
  uploadIntentId: string;
  declaredByteLength: number;
  declaredMediaType: WorkshopSourceImageMediaType;
  uploadDeadlineAt: Date;
}>;

export type AuthorizeImageNormalizationRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  authorizedAt: Date;
}>;

export type RejectImageNormalizationRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  rejectedAt: Date;
  gcOutboxId: string;
}>;

export type RejectedImageNormalization = Readonly<{
  gcOutboxId: string | null;
}>;

export type ClaimImageNormalizationRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  leaseId: string;
  claimedAt: Date;
  receivedByteLength: number;
  receivedMediaType: WorkshopSourceImageMediaType;
}>;

export type PlanNormalizedImageRecord = Readonly<{
  claim: NormalizeImageClaim;
  pathname: ServerOwnedBlobPathname;
  metadata: NormalizedPrivateImageMetadataV1;
  plannedAt: Date;
}>;

export type FinalizeImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  pathname: ServerOwnedBlobPathname;
  metadata: NormalizedPrivateImageMetadataV1;
  blobUrl: string;
  etag: string;
  completedAt: Date;
}>;

export type FinalizedImageNormalization = Readonly<{
  metadata: NormalizedPrivateImageMetadataV1;
}>;

export type FailImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  failureCode: WorkshopImageErrorCode;
  failedAt: Date;
  gcOutboxId: string;
}>;

export type FailedImageNormalization = Readonly<{
  /** Present when this transition established a pending-delete GC lifecycle. */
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

export type ExpireUploadRecord = Readonly<{
  environment: 'preview' | 'production';
  uploadIntentId: string;
  now: Date;
  gcOutboxId: string;
}>;

export type PrivateImageGcCompletion = Readonly<{ status: 'completed' }>;

export type PrivateImageGcContinuation = Readonly<{
  status: 'retryable';
  retryAt: Date;
}>;

export type ExpireUploadResult =
  | Readonly<{ status: 'completed'; gcOutboxId: string | null }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>;

export type PrivateImageGcClaim = Readonly<{
  privateObjectId: string;
  leaseId: string;
  pathname: ServerOwnedBlobPathname;
  deleteAttemptCount: number;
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
}

export interface WorkshopImageNormalizationPersistence<Transaction> {
  authorizeNormalization(
    transaction: Transaction,
    record: AuthorizeImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<NormalizeImageAdmission>>;
  rejectNormalization(
    transaction: Transaction,
    record: RejectImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<RejectedImageNormalization>>;
  claimNormalization(
    transaction: Transaction,
    record: ClaimImageNormalizationRecord,
  ): Promise<WorkshopImagePersistenceResult<NormalizeImageClaim>>;
  planNormalizedImage(
    transaction: Transaction,
    record: PlanNormalizedImageRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedPrivateImageObject>>;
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
  expireUpload(
    transaction: Transaction,
    record: ExpireUploadRecord,
  ): Promise<ExpireUploadResult>;
  claimPrivateImageGc(
    transaction: Transaction,
    record: ClaimPrivateImageGcRecord,
  ): Promise<PrivateImageGcClaimResult>;
  completePrivateImageGc(
    transaction: Transaction,
    record: CompletePrivateImageGcRecord,
  ): Promise<PrivateImageGcCompletion | null>;
  failPrivateImageGc(
    transaction: Transaction,
    record: FailPrivateImageGcRecord,
  ): Promise<PrivateImageGcContinuation | null>;
}
