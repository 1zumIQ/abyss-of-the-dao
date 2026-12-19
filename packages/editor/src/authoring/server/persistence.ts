import 'server-only';

import type {
  DeletedDraftAsset,
  RenamedDraftAsset,
} from '@daoyuan/editor/domain/asset-mutations';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  WorkshopAuthoringError,
  workshopAuthoringErrorPresentation,
  type SavedAuthoringDraft,
  type WorkshopAuthoringCheck,
  type WorkshopAuthoringErrorCode,
} from '@daoyuan/editor/domain/contracts';
import { type DeletedUnpublishedPackage } from '@daoyuan/editor/authoring/domain';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import type { AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';
import type { EncodedAuthoringDraft } from '@daoyuan/editor/drafts/draft-storage';
import type { WorkshopAuthoringMode } from '@daoyuan/editor/authoring/domain';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';

export type PersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopAuthoringErrorCode;
  cause?: unknown;
  /** The rejected comparison, when the failure came from one. */
  check?: WorkshopAuthoringCheck;
}>;

export type PersistenceResult<Value> = Readonly<{
  ok: true;
  value: Value;
}> | PersistenceFailure;

// Keep private diagnostics only where they differ from the public explanation.
const failureMessages: Partial<Record<WorkshopAuthoringErrorCode, string>> = {
  DRAFT_DATA_INVALID: 'The persisted Workshop draft is invalid',
  ENTRY_IDENTITY_CHANGED: 'A server-owned Workshop entry identity was changed',
  ENTRY_ORDER_INVALID: 'Workshop entry ordering is not a complete type-safe permutation',
  STYLE_ORDER_INVALID: 'Workshop style ordering is not a complete permutation',
  ASSET_NOT_FOUND: 'The requested Workshop asset does not exist',
  ASSET_PATH_CONFLICT: 'The requested Workshop asset path is already in use',
  ASSET_REFERENCE_PARSE_FAILED: 'The Workshop asset references could not be parsed safely',
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 'The publisher unpublished content quota would be exceeded',
  PACKAGE_RELEASE_DATA_INVALID: 'The latest Workshop release is invalid',
  PACKAGE_WORKFLOW_ACTIVE: 'Workshop package work is still in progress; retry after it finishes',
  PROFILE_USAGE_NOT_FOUND: 'The Workshop publisher usage record does not exist',
};

export function unwrapWorkshopAuthoringPersistenceResult<Value>(
  result: PersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  throw new WorkshopAuthoringError(result.code, failureMessages[result.code] ?? workshopAuthoringErrorPresentation[result.code].message, {
    cause: result.cause,
    ...(result.check === undefined ? {} : { check: result.check }),
  });
}

export type CreatePackageDraftRecord = Readonly<{
  actor: WorkshopActor;
  type: WorkshopPackageType;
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
  draft: ReadonlyAuthoringDraftData;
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
    currentDraft: ReadonlyAuthoringDraftData,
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

export type PersistedDraftAssetMutation = (
  RenamedDraftAsset | DeletedDraftAsset
) & Readonly<{
  gcHandoffs: readonly PrivateImageGcHandoff[];
}>;

export type PersistedDeletedUnpublishedPackageMutation = Readonly<{
  response: DeletedUnpublishedPackage;
  cleanupOutboxId: string | null;
  /** Outboxes the deletion participant scheduled for objects of cascaded rows. */
  participantOutboxIds: readonly string[];
  gcHandoffs: readonly PrivateImageGcHandoff[];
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
