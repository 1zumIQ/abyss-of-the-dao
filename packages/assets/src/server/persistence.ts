import 'server-only';

import type {
  NormalizedPrivateImageMetadataV1,
  WorkshopImageErrorCode,
  WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import type {
  EntryContentSourceV1,
  WorkshopEntryResourceKind,
  WorkshopEntryResourceMetadata,
} from '@daoyuan/domain/entry-content/resource';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';

export type WorkshopImagePersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopImageErrorCode;
}>;

type WorkshopImagePersistenceSuccess<Value> = Readonly<{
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

type CancelledImageUpload = Readonly<{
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

/** The exact owner of one upload's processing lease, whatever its resource kind. */
export type UploadLeaseClaim = Readonly<{
  uploadIntentId: string;
  leaseId: string;
  ownerProfileId: string;
  packageRecordId: string;
  draftId: string;
  privateObjectId: string;
  environment: 'preview' | 'production';
}>;

export type NormalizeImageClaim = UploadLeaseClaim & Readonly<{
  kind: 'claimed';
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

type AuthorizeImageNormalizationRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  authorizedAt: Date;
}>;

type RejectImageNormalizationRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  rejectedAt: Date;
  gcOutboxId: string;
}>;

type RejectedImageNormalization = Readonly<{
  gcOutboxId: string | null;
}>;

type ClaimImageNormalizationRecord = Readonly<{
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

type FinalizeImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  pathname: ServerOwnedBlobPathname;
  metadata: NormalizedPrivateImageMetadataV1;
  blobUrl: string;
  etag: string;
  completedAt: Date;
}>;

type FinalizedImageNormalization = Readonly<{
  metadata: NormalizedPrivateImageMetadataV1;
}>;

type FailImageNormalizationRecord = Readonly<{
  claim: NormalizeImageClaim;
  failureCode: WorkshopImageErrorCode;
  failedAt: Date;
  gcOutboxId: string;
}>;

type FailedImageNormalization = Readonly<{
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

type AttachedImage = Readonly<{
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

type GetPrivateImagePreviewRecord = Readonly<{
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

type GetDraftAssetPreviewRecord = Readonly<{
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

type PrivateImageGcCompletion = Readonly<{ status: 'completed' }>;

type PrivateImageGcContinuation = Readonly<{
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

type CompletePrivateImageGcRecord = Readonly<{
  privateObjectId: string;
  leaseId: string;
  completedAt: Date;
}>;

type FailPrivateImageGcRecord = Readonly<{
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

/** A Regex/script resource upload, admitted under its upload intent. */
export type EntryContentAdmission = Readonly<{
  uploadIntentId: string;
  resourceKind: WorkshopEntryResourceKind;
  declaredByteLength: number;
  uploadDeadlineAt: Date;
}>;

export type EntryContentClaim = UploadLeaseClaim & EntryContentAdmission;

export type BeginEntryContentUploadRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  draftId: string;
  clientRequestId: string;
  resourceKind: WorkshopEntryResourceKind;
  declaredByteLength: number;
  uploadIntentId: string;
  privateObjectId: string;
  createdAt: Date;
  uploadDeadlineAt: Date;
  expiryOutboxId: string;
}>;

export type PersistedEntryContentReservation = Readonly<{
  uploadIntentId: string;
  uploadDeadlineAt: Date;
  /** Present only when this transaction created the first durable expiry handoff. */
  expiryOutboxId: string | null;
}>;

type EntryContentIntentRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  uploadIntentId: string;
  resourceKind: WorkshopEntryResourceKind;
}>;

/** The canonical object facts of one prepared resource. */
export type PreparedEntryContentObject = Readonly<{
  sha256: string;
  blobId: string;
  byteLength: number;
  contentVersion: number;
}>;

export type ResolvedEntryContent =
  /** An equal live object of the package now backs the upload; nothing is written. */
  | Readonly<{ kind: 'reused'; privateObjectId: string }>
  /** The upload owns a new planned object whose bytes must be written. */
  | Readonly<{ kind: 'planned'; privateObjectId: string; pathname: ServerOwnedBlobPathname }>
  /** An equal object is being deleted; the upload is busy until this cleanup settles it. */
  | Readonly<{ kind: 'deleting'; gcOutboxId: string }>;

/** Draft reducers authoring owns for resource entries, bound by the composition root. */
export type WorkshopEntryResourceDraftReducers = Readonly<{
  create: (
    draft: ReadonlyAuthoringDraftData,
    input: Readonly<{
      type: WorkshopEntryResourceKind;
      metadata: WorkshopEntryResourceMetadata;
      source: EntryContentSourceV1;
    }>,
    identities: Readonly<{ entryId: () => string; regexId: () => string }>,
  ) => Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }>;
  replace: (
    draft: ReadonlyAuthoringDraftData,
    entryId: string,
    input: Readonly<{ type: WorkshopEntryResourceKind; source: EntryContentSourceV1 }>,
  ) => ReadonlyAuthoringDraftData;
}>;

export type AttachEntryContentRecord = Readonly<{
  actor: WorkshopActor;
  environment: 'preview' | 'production';
  draftId: string;
  uploadIntentId: string;
  expectedRevision: number;
  operation:
    | Readonly<{
        kind: 'create';
        entryId: string;
        regexId: string;
        metadata: WorkshopEntryResourceMetadata;
      }>
    | Readonly<{ kind: 'replace'; entryId: string }>;
  mutationFingerprint: string;
  attachedAt: Date;
  /** The script flag also governs attaching an already uploaded script. */
  scriptAuthoringEnabled: boolean;
}>;

export type PersistedAttachedEntryContent = Readonly<{
  draftId: string;
  entryId: string;
  revision: number;
  status: 'attached' | 'unchanged';
}>;

export interface WorkshopEntryContentPersistence<Transaction> {
  beginUpload(
    transaction: Transaction,
    record: BeginEntryContentUploadRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedEntryContentReservation>>;
  /** Admits the intent under whichever entry kind it was begun as. */
  authorizeContent(
    transaction: Transaction,
    record: Omit<EntryContentIntentRecord, 'resourceKind'> & Readonly<{ authorizedAt: Date }>,
  ): Promise<WorkshopImagePersistenceResult<EntryContentAdmission>>;
  rejectContent(
    transaction: Transaction,
    record: EntryContentIntentRecord & Readonly<{ rejectedAt: Date; gcOutboxId: string }>,
  ): Promise<WorkshopImagePersistenceResult<null>>;
  claimContent(
    transaction: Transaction,
    record: EntryContentIntentRecord & Readonly<{
      leaseId: string;
      claimedAt: Date;
      receivedByteLength: number;
    }>,
  ): Promise<WorkshopImagePersistenceResult<EntryContentClaim>>;
  resolveContent(
    transaction: Transaction,
    record: Readonly<{
      claim: EntryContentClaim;
      prepared: PreparedEntryContentObject;
      pathname: ServerOwnedBlobPathname;
      resolvedAt: Date;
      gcOutboxId: string;
    }>,
  ): Promise<WorkshopImagePersistenceResult<ResolvedEntryContent>>;
  finalizeContent(
    transaction: Transaction,
    record: Readonly<{ claim: EntryContentClaim; blobUrl: string; etag: string; completedAt: Date }>,
  ): Promise<WorkshopImagePersistenceResult<null>>;
  failContent(
    transaction: Transaction,
    record: Readonly<{
      claim: EntryContentClaim;
      failureCode: WorkshopImageErrorCode;
      failedAt: Date;
      gcOutboxId: string;
    }>,
  ): Promise<WorkshopImagePersistenceResult<Readonly<{ gcOutboxId: string | null }>>>;
  attachContent(
    transaction: Transaction,
    record: AttachEntryContentRecord,
  ): Promise<WorkshopImagePersistenceResult<PersistedAttachedEntryContent>>;
}
