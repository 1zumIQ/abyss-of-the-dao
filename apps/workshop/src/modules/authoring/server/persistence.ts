import 'server-only';

import type {
  AuthoringPackageListItem,
  CreatedNextVersionDraft,
  CreatedPackageDraft,
  DeletedDraftAsset,
  DeletedUnpublishedPackage,
  LoadedAuthoringDraft,
  RenamedDraftAsset,
  SavedAuthoringDraft,
  WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain';
import type { AuthoringDraftDataV1 } from '@/modules/content/domain';
import type { EncodedAuthoringDraft } from '@/modules/content/server';
import type { WorkshopActor } from '@/modules/identity/domain';

export type PersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopAuthoringErrorCode;
}>;

export type PersistenceSuccess<Value> = Readonly<{
  ok: true;
  value: Value;
}>;

export type PersistenceResult<Value> = PersistenceSuccess<Value> | PersistenceFailure;

export type CreatePackageDraftRecord = Readonly<{
  actor: WorkshopActor;
  type: 'dlc' | 'mod';
  slug: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  encodedDraft: EncodedAuthoringDraft;
}>;

export type CreateNextVersionDraftRecord = Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
}>;

export type GetAuthoringDraftRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
}>;

export type ListAuthoringPackagesRecord = Readonly<{
  actor: WorkshopActor;
}>;

export type SaveAuthoringDraftRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  draft: AuthoringDraftDataV1;
}>;

export type AuthoringDraftIdentityDelta = Readonly<{
  createdEntryIds: readonly string[];
  deletedEntryIds: readonly string[];
  /** Asset identities are optional for backwards-compatible entry-only reducers. */
  createdAssetIds?: readonly string[];
  deletedAssetIds?: readonly string[];
}>;

export type AuthoringDraftMutation<Result> = Readonly<{
  draft: AuthoringDraftDataV1;
  identityDelta: AuthoringDraftIdentityDelta;
  result: Result;
}>;

export type MutateAuthoringDraftRecord<Result> = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  /** Runs synchronously against a detached Draft after ownership, locks and revision checks. */
  reduce: (currentDraft: AuthoringDraftDataV1) => AuthoringDraftMutation<Result>;
}>;

export type MutatedAuthoringDraft<Result> = Readonly<{
  savedDraft: SavedAuthoringDraft;
  result: Result;
}>;

export type DeleteUnpublishedPackageRecord = Readonly<{
  actor: WorkshopActor;
  packageRecordId: string;
  cleanupBatchId: string;
  requestedAt: string;
}>;

export type PreparedDraftAssetReferenceRewrite = Readonly<{
  sourcePath: string;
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
  createPackageDraft(
    transaction: Transaction,
    record: CreatePackageDraftRecord,
  ): Promise<PersistenceResult<CreatedPackageDraft>>;
  createNextVersionDraft(
    transaction: Transaction,
    record: CreateNextVersionDraftRecord,
  ): Promise<PersistenceResult<CreatedNextVersionDraft>>;
  getDraft(
    transaction: Transaction,
    record: GetAuthoringDraftRecord,
  ): Promise<PersistenceResult<LoadedAuthoringDraft>>;
  listPackages(
    transaction: Transaction,
    record: ListAuthoringPackagesRecord,
  ): Promise<PersistenceResult<readonly AuthoringPackageListItem[]>>;
  saveDraft(
    transaction: Transaction,
    record: SaveAuthoringDraftRecord,
  ): Promise<PersistenceResult<SavedAuthoringDraft>>;
  mutateDraft<Result>(
    transaction: Transaction,
    record: MutateAuthoringDraftRecord<Result>,
  ): Promise<PersistenceResult<MutatedAuthoringDraft<Result>>>;
  mutateAsset(
    transaction: Transaction,
    record: MutateDraftAssetRecord,
  ): Promise<PersistenceResult<RenamedDraftAsset | DeletedDraftAsset>>;
  deleteUnpublishedPackage(
    transaction: Transaction,
    record: DeleteUnpublishedPackageRecord,
  ): Promise<PersistenceResult<DeletedUnpublishedPackage>>;
}
