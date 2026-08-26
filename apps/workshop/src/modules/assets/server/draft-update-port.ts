import 'server-only';

import type {
  AuthoringDraftSliceAddressV1,
  ReadonlyAuthoringDraftDataV1,
} from '@/modules/content/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';

type Awaitable<Value> = Value | Promise<Value>;

export type WorkshopImageDraftUpdateRecord = Readonly<{
  actor: WorkshopActor;
  draftId: string;
  expectedRevision: number;
  requiredPrivateUsageProfileIds: readonly string[];
}>;

export type WorkshopImageLockedDraft = Readonly<{
  packageRecordId: string;
  packageType: 'dlc' | 'mod';
  draft: ReadonlyAuthoringDraftDataV1;
}>;

export type WorkshopImageDraftUpdateProposal<Result> = Readonly<{
  draft: ReadonlyAuthoringDraftDataV1;
  changedSlices: readonly AuthoringDraftSliceAddressV1[];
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

export type WorkshopImageDraftUpdateFactory<Result> = (
  context: Readonly<{
    transaction: Pick<WorkshopDatabaseTransaction, 'select'>;
    lockedDraft: WorkshopImageLockedDraft;
  }>,
) => Awaitable<WorkshopImageDraftUpdateProposal<Result>>;

export type WorkshopImageDraftUpdateResult<Result> =
  | Readonly<{ ok: false; code: string }>
  | Readonly<{
      ok: true;
      value: Readonly<{
        savedDraft: Readonly<{ revision: number }>;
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
