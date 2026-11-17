import 'server-only';

import type { AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

type Awaitable<Value> = Value | Promise<Value>;

type WorkshopImageDraftUpdateRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  requiredPrivateUsageProfileIds: readonly string[];
}>;

type WorkshopImageLockedDraft = Readonly<{
  packageRecordId: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  draft: ReadonlyAuthoringDraftData;
}>;

type WorkshopImageDraftUpdateProposal<Result> = Readonly<{
  draft: ReadonlyAuthoringDraftData;
  changedSlices: readonly AuthoringDraftSliceAddressV2[];
  identityDelta: Readonly<{
    createdEntryIds: readonly string[];
    deletedEntryIds: readonly string[];
    createdAssetIds: readonly string[];
    deletedAssetIds: readonly string[];
  }>;
  result: Result;
  afterWrite?: (context: Readonly<{
    transaction: WorkshopDatabaseTransaction;
    savedDraft: Readonly<{ revision: number }>;
  }>) => Awaitable<void>;
}>;

type WorkshopImageDraftUpdateFactory<Result> = (
  context: Readonly<{
    transaction: Pick<WorkshopDatabaseTransaction, 'select'>;
    lockedDraft: WorkshopImageLockedDraft;
  }>,
) => Awaitable<WorkshopImageDraftUpdateProposal<Result>>;

type WorkshopImageDraftUpdateResult<Result> =
  | Readonly<{ ok: false; code: string }>
  | Readonly<{
      ok: true;
      value: Readonly<{
        /** `changed` is false when the proposal equals the current Draft and nothing was written. */
        savedDraft: Readonly<{ revision: number; changed?: boolean }>;
        result: Result;
      }>;
    }>;

/**
 * Authoring-owned atomic Draft mutation capability required by image attachment.
 *
 * The assets module owns only this structural port; the App Router composition
 * root binds the authoring implementation without creating an assets→authoring
 * runtime dependency.
 */
export interface WorkshopImageDraftUpdatePort {
  apply<Result>(
    transaction: WorkshopDatabaseTransaction,
    record: WorkshopImageDraftUpdateRecord,
    createProposal: WorkshopImageDraftUpdateFactory<Result>,
  ): Promise<WorkshopImageDraftUpdateResult<Result>>;
}
