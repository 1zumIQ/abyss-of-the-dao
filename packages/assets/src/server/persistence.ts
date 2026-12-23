import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import type { workshopPrivateImageObjects } from '@daoyuan/database/workshop/schema';
import type {
  NormalizedPrivateImageMetadataV1,
  WorkshopImageErrorCode,
  WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import type { AttachEntryContentCommandV1, AttachedEntryContentV1 } from '@daoyuan/domain/assets/entry-content';
import type {
  WorkshopEntryResourceKind,
  WorkshopEntryResourceMetadata,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { ServerOwnedBlobPathname, WorkshopBlobAccess } from '@daoyuan/blob/workshop';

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

export type PersistedUploadIntent = UploadClaim & NormalizeImageAdmission & Readonly<{
  reservedBytes: number;
}>;

export type PersistedUploadReservation = Readonly<{
  intent: PersistedUploadIntent;
  /** Present only when this transaction created the first durable expiry handoff. */
  expiryOutboxId: string | null;
}>;

export type BeginImageUploadRecord = Omit<PersistedUploadIntent, 'ownerProfileId' | 'packageRecordId'> & Readonly<{
  actor: WorkshopActor;
  clientRequestId: string;
  createdAt: Date;
  expiryOutboxId: string;
}>;

export type CancelImageUploadRecord = UploadIntentAddress & Readonly<{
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
  environment: PackageReleaseEnvironment;
  state: typeof workshopPrivateImageObjects.$inferSelect.state;
  pathname: ServerOwnedBlobPathname;
  blobUrl: string | null;
  etag: string | null;
  metadata: NormalizedPrivateImageMetadataV1;
  referenceCount: number;
  quotaReleasedAt: Date | null;
}>;

/** The exact lineage of one processing upload, whatever its resource kind. */
export type UploadClaim = Readonly<{
  uploadIntentId: string;
  ownerProfileId: string;
  packageRecordId: string;
  draftId: string;
  privateObjectId: string;
  environment: PackageReleaseEnvironment;
}>;

export type NormalizeImageClaim = UploadClaim & NormalizeImageAdmission & Readonly<{ kind: 'claimed' }>;

type UploadAdmission = Readonly<{
  uploadIntentId: string;
  declaredByteLength: number;
  uploadDeadlineAt: Date;
}>;

export type NormalizeImageAdmission = UploadAdmission & Readonly<{
  declaredMediaType: WorkshopSourceImageMediaType;
}>;

type UploadIntentAddress = Pick<BeginImageUploadRecord, 'actor' | 'environment' | 'uploadIntentId'>;

type AuthorizeImageNormalizationRecord = UploadIntentAddress & Readonly<{
  authorizedAt: Date;
}>;

type RejectImageNormalizationRecord = UploadIntentAddress & Readonly<{
  rejectedAt: Date;
  gcOutboxId: string;
}>;

type ClaimImageNormalizationRecord = UploadIntentAddress & Readonly<{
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

type FinalizeImageNormalizationRecord = Omit<PlanNormalizedImageRecord, 'plannedAt'> & Readonly<{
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
  environment: PackageReleaseEnvironment;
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

/** A stored image whose identity persistence decoded with the Domain image schema. */
export type ImagePreviewDescriptor = Readonly<Pick<NormalizedPrivateImageMetadataV1,
  'blobId' | 'sha256' | 'mimeType' | 'width' | 'height' | 'byteLength'
> & { pathname: ServerOwnedBlobPathname; etag: string }>;

export type PrivateImagePreviewDescriptor = ImagePreviewDescriptor & Readonly<{ privateObjectId: string }>;

type GetPrivateImagePreviewRecord = Readonly<{
  actor: WorkshopActor;
  environment: PackageReleaseEnvironment;
  privateObjectId: string;
}>;

/** A stored image whose identity persistence decoded with the Domain image schema. */
export type DraftAssetPreviewDescriptor = ImagePreviewDescriptor & Readonly<{ store: WorkshopBlobAccess }>;

type GetDraftAssetPreviewRecord = Readonly<{
  actor: WorkshopActor;
  environment: PackageReleaseEnvironment;
  draftId: string;
  assetId: string;
}>;

export type ExpireUploadRecord = Readonly<{
  environment: PackageReleaseEnvironment;
  uploadIntentId: string;
  now: Date;
  gcOutboxId: string;
}>;

export type ExpireUploadResult =
  | Readonly<{ status: 'completed'; gcOutboxId: string | null }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>;

export type PrivateImageGcRecord = Readonly<{
  environment: PackageReleaseEnvironment;
  privateObjectId: string;
  now: Date;
}>;

export type PrivateImageGcFailure = Readonly<{
  cause: unknown;
  phase: 'blob_delete' | 'blob_delete_verify';
}>;

export type PrivateImageGcResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'retryable'; failure: PrivateImageGcFailure }>;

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
  ): Promise<WorkshopImagePersistenceResult<null>>;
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
  deletePrivateImage(
    transaction: Transaction,
    record: PrivateImageGcRecord,
    deleteBlob: (pathname: ServerOwnedBlobPathname) => Promise<PrivateImageGcFailure | null>,
    now: () => Date,
  ): Promise<PrivateImageGcResult>;
}

/** A Regex/script resource upload, admitted under its upload intent. */
export type EntryContentAdmission = UploadAdmission & Readonly<{
  resourceKind: WorkshopEntryResourceKind;
}>;

export type EntryContentClaim = UploadClaim & EntryContentAdmission;

export type BeginEntryContentUploadRecord = Omit<BeginImageUploadRecord, 'declaredMediaType' | 'reservedBytes'>
  & Readonly<{ resourceKind: WorkshopEntryResourceKind }>;

export type PersistedEntryContentReservation = Readonly<{
  uploadIntentId: string;
  uploadDeadlineAt: Date;
  /** Present only when this transaction created the first durable expiry handoff. */
  expiryOutboxId: string | null;
}>;

type EntryContentIntentRecord = UploadIntentAddress & Readonly<{
  resourceKind: WorkshopEntryResourceKind;
}>;

/** The canonical object facts of one prepared resource. */
export type PreparedEntryContentObject = Readonly<{
  sha256: string;
  blobId: string;
  byteLength: number;
  contentVersion: number;
}>;

export type PreparedPatch = Pick<PreparedEntryContentObject, 'blobId' | 'contentVersion' | 'sha256'>
  & Pick<BeginEntryContentUploadRecord, 'resourceKind' | 'environment'>
  & Readonly<{ uploadIntentId: string | null }>;

export type ResolvedEntryContent =
  /** An equal live object of the package now backs the upload; nothing is written. */
  | Readonly<{ kind: 'reused'; privateObjectId: string }>
  /** The upload owns a new planned object whose bytes must be written. */
  | Readonly<{ kind: 'planned'; privateObjectId: string; pathname: ServerOwnedBlobPathname }>
  /** An equal object is being deleted; the upload is busy until this cleanup settles it. */
  | Readonly<{ kind: 'deleting'; gcOutboxId: string }>;

/** Draft reducers authoring owns for resource entries, bound by the composition root. */
export type AttachEntryContentRecord = UploadIntentAddress & Readonly<{
  draftId: string;
  expectedRevision: number;
  operation:
    | Readonly<{
        kind: 'create';
        entryId: string;
        regexId: string;
        metadata: WorkshopEntryResourceMetadata;
      }>
    | Readonly<Extract<AttachEntryContentCommandV1['operation'], { kind: 'replace' }>>;
  mutationFingerprint: string;
  attachedAt: Date;
  /** The script flag also governs attaching an already uploaded script. */
  scriptAuthoringEnabled: boolean;
}>;

export type PersistedAttachedEntryContent = Readonly<AttachedEntryContentV1['data']>;

export interface WorkshopEntryContentPersistence<Transaction> {
  /** A live package object needs no upload. The Draft CAS locks it again before binding. */
  claimPatch(
    transaction: Transaction,
    record: BeginEntryContentUploadRecord & Pick<PreparedEntryContentObject, 'sha256'>,
  ): Promise<WorkshopImagePersistenceResult<{
    claim: EntryContentClaim;
    expiryOutboxId: PersistedEntryContentReservation['expiryOutboxId'];
  } | null>>;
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
}
