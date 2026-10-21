import 'server-only';

import type {
  DeletedDraftAsset,
  RenamedDraftAsset,
} from '@/modules/authoring/domain/asset-mutations';
import {
  WorkshopAuthoringError,
  type CreatedNextVersionDraft,
  type DeletedUnpublishedPackage,
  type SavedAuthoringDraft,
  type WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain/contracts';
import type { ReadonlyAuthoringDraftDataV2 } from '@/modules/content/domain/draft';
import type { AuthoringDraftSliceAddressV2 } from '@/modules/content/domain/draft-slices';
import type { EncodedAuthoringDraft } from '@/modules/content/server/draft-storage';
import type { WorkshopAuthoringMode } from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';

export type PersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopAuthoringErrorCode;
  cause?: unknown;
}>;

export type PersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type PersistenceResult<Value> = PersistenceSuccess<Value> | PersistenceFailure;

const failureMessages: Readonly<Record<WorkshopAuthoringErrorCode, string>> = {
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  DRAFT_DATA_INVALID: 'The persisted Workshop draft is invalid',
  ENTRY_NOT_FOUND: 'The requested Workshop entry does not exist',
  ENTRY_IDENTITY_CHANGED: 'A server-owned Workshop entry identity was changed',
  ENTRY_CONVERSION_INVALID: 'The Workshop entry cannot use the requested representation',
  ENTRY_ORDER_INVALID: 'Workshop entry ordering is not a complete type-safe permutation',
  RELATION_TARGET_UNAVAILABLE: 'A requested Workshop relation target is unavailable',
  STYLE_NOT_FOUND: 'The requested Workshop style does not exist',
  STYLE_PATH_CONFLICT: 'The requested Workshop style path is already in use',
  STYLE_ORDER_INVALID: 'Workshop style ordering is not a complete permutation',
  ASSET_NOT_FOUND: 'The requested Workshop asset does not exist',
  ASSET_PATH_CONFLICT: 'The requested Workshop asset path is already in use',
  ASSET_REFERENCE_PARSE_FAILED: 'The Workshop asset references could not be parsed safely',
  AUTHORING_SECTION_TOO_LARGE: 'The Workshop authoring section exceeds its content size limit',
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 'The publisher unpublished content quota would be exceeded',
  PACKAGE_NOT_FOUND: 'The requested Workshop package does not exist',
  PACKAGE_RELEASE_NOT_FOUND: 'The Workshop package has no published release',
  PACKAGE_RELEASE_DATA_INVALID: 'The latest Workshop release is invalid',
  PACKAGE_WORKFLOW_ACTIVE: 'Workshop package work is still in progress; retry after it finishes',
  PACKAGE_ALREADY_PUBLISHED: 'A published Workshop package cannot be permanently deleted',
  PACKAGE_SLUG_CONFLICT: 'The Workshop package slug is already in use',
  CREATE_REQUEST_CONFLICT: 'The Workshop creation request identity is already in use',
  PROFILE_USAGE_NOT_FOUND: 'The Workshop publisher usage record does not exist',
};

export function unwrapWorkshopAuthoringPersistenceResult<Value>(
  result: PersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  throw new WorkshopAuthoringError(result.code, failureMessages[result.code], { cause: result.cause });
}

export type CreatePackageDraftRecord = Readonly<{
  actor: WorkshopActor;
  type: 'dlc' | 'mod';
  slug: string;
  clientRequestId: string;
  creationCommandHash: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  authoringMode?: WorkshopAuthoringMode;
  /** Lazy initialization runs only after the creation replay lock misses. */
  encodedDraft: EncodedAuthoringDraft | (() => Promise<EncodedAuthoringDraft>);
}>;

export type CreateNextVersionDraftRecord = Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  clientRequestId: string;
  creationCommandHash: string;
  workItemId: string;
  draftId: string;
}>;

export type AuthoringDraftIdentityDelta = Readonly<{
  createdEntryIds: readonly string[];
  deletedEntryIds: readonly string[];
  createdAssetIds: readonly string[];
  deletedAssetIds: readonly string[];
}>;

export type AuthoringDraftMutation<Result> = Readonly<{
  draft: ReadonlyAuthoringDraftDataV2;
  changedSlices: readonly AuthoringDraftSliceAddressV2[];
  identityDelta: AuthoringDraftIdentityDelta;
  result: Result;
}>;

export type MutateAuthoringDraftRecord<Result> = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  /** Pure computation on a verified Draft; locked identity and quota are rechecked before writing. */
  reduce: (
    currentDraft: ReadonlyAuthoringDraftDataV2,
  ) => AuthoringDraftMutation<Result>;
}>;

export type MutatedAuthoringDraft<Result> = Readonly<{
  savedDraft: SavedAuthoringDraft;
  result: Result;
}>;

export type DeleteUnpublishedPackageRecord = Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  cleanupBatchId: string;
  cleanupOutboxId: string;
  requestedAt: string;
}>;

export type PrivateImageGcHandoff = Readonly<{
  privateObjectId: string;
  availableAt: Date;
}>;

export type SchedulePrivateImageGcHandoffRecord = PrivateImageGcHandoff & Readonly<{
  outboxId: string;
}>;

export type PersistedDraftAssetMutation = (
  RenamedDraftAsset | DeletedDraftAsset
) & Readonly<{
  gcHandoffs: readonly PrivateImageGcHandoff[];
}>;

export type DeletedDraftAssetMutation = Readonly<{
  response: DeletedDraftAsset;
  cleanupOutboxIds: readonly string[];
}>;

export type PersistedDeletedUnpublishedPackageMutation = Readonly<{
  response: DeletedUnpublishedPackage;
  cleanupOutboxId: string | null;
  gcHandoffs: readonly PrivateImageGcHandoff[];
}>;

export type DeletedUnpublishedPackageMutation = Readonly<{
  response: DeletedUnpublishedPackage;
  cleanupOutboxIds: readonly string[];
}>;

export type PreparedDraftAssetReferenceRewrite = Readonly<{
  sourcePath: string;
  entryContents: Readonly<Record<string, string>>;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
}>;

export type MutateDraftAssetRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  assetId: string;
  expectedRevision: number;
  references: PreparedDraftAssetReferenceRewrite;
  operation:
    | Readonly<{ kind: 'rename'; path: string }>
    | Readonly<{ kind: 'delete' }>
    | Readonly<{ kind: 'delete_cover' }>;
}>;

export interface WorkshopAuthoringPersistence<Transaction> {
  createNextVersionDraft(
    transaction: Transaction,
    record: CreateNextVersionDraftRecord,
  ): Promise<PersistenceResult<CreatedNextVersionDraft>>;
  mutateDraft<Result>(
    transaction: Transaction,
    record: MutateAuthoringDraftRecord<Result>,
  ): Promise<PersistenceResult<MutatedAuthoringDraft<Result>>>;
  mutateAsset(
    transaction: Transaction,
    record: MutateDraftAssetRecord,
  ): Promise<PersistenceResult<PersistedDraftAssetMutation>>;
  deleteUnpublishedPackage(
    transaction: Transaction,
    record: DeleteUnpublishedPackageRecord,
  ): Promise<PersistenceResult<PersistedDeletedUnpublishedPackageMutation>>;
  schedulePrivateImageGcHandoffs(
    transaction: Transaction,
    records: readonly SchedulePrivateImageGcHandoffRecord[],
  ): Promise<readonly string[]>;
}
