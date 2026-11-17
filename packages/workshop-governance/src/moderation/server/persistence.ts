import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  ListWorkshopPackageGovernanceQueryV1,
  ListWorkshopPackageReleaseGovernanceQueryV1,
  RestoreWorkshopPackageCommandDataV1,
  RestoreWorkshopPackageReleaseCommandDataV1,
  SoftDeleteWorkshopPackageCommandDataV1,
  WorkshopModerationErrorCode,
  WorkshopPackageGovernanceReadModelV1,
  WorkshopPackageModerationMutationV1,
  WorkshopPackageReleaseGovernanceReadModelV1,
  WorkshopPackageReleaseModerationMutationV1,
  WorkshopReleaseModerationErrorCode,
  YankWorkshopPackageReleaseCommandDataV1,
} from '@daoyuan/workshop-governance/moderation/domain';

/** Persistence ports implemented by the Drizzle adapters in this module. */

export type WorkshopModerationCommandRecord<Command> = Readonly<{
  actor: WorkshopActor;
  command: Command;
  createOccurredAt: () => string;
}>;

export type WorkshopModerationWriteResult<Mutation, FailureCode extends string> =
  | Readonly<{ ok: true; value: Mutation; registryRequestId: string | null }>
  | Readonly<{ ok: false; code: FailureCode; cause?: unknown }>;

export type WorkshopPackageGovernancePersistence<Transaction> = Readonly<{
  listPublishedPackages: (
    transaction: Transaction,
    query: ListWorkshopPackageGovernanceQueryV1,
  ) => Promise<WorkshopPackageGovernanceReadModelV1>;
}>;

export type WorkshopSoftDeletePackageRecord =
  WorkshopModerationCommandRecord<SoftDeleteWorkshopPackageCommandDataV1>;

export type WorkshopRestorePackageRecord =
  WorkshopModerationCommandRecord<RestoreWorkshopPackageCommandDataV1>;

export type WorkshopModerationPersistenceResult = WorkshopModerationWriteResult<
  WorkshopPackageModerationMutationV1,
  WorkshopModerationErrorCode
>;

export type WorkshopModerationPersistence<Transaction> = Readonly<{
  softDeletePackage: (
    transaction: Transaction,
    record: WorkshopSoftDeletePackageRecord,
  ) => Promise<WorkshopModerationPersistenceResult>;
  restorePackage: (
    transaction: Transaction,
    record: WorkshopRestorePackageRecord,
  ) => Promise<WorkshopModerationPersistenceResult>;
}>;

export type WorkshopPackageReleaseReadPersistence<Transaction> = Readonly<{
  /** The record ID of the published work with this package ID; null when none is published. */
  findPackageRecordId: (
    transaction: Transaction,
    packageId: string,
  ) => Promise<string | null>;
  /** The work a work page heads with, without its versions. */
  readPackage: (
    transaction: Transaction,
    packageRecordId: string,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1['package'] | null>;
  readPackageReleases: (
    transaction: Transaction,
    packageRecordId: string,
    query: ListWorkshopPackageReleaseGovernanceQueryV1,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
}>;

export type WorkshopYankPackageReleaseRecord =
  WorkshopModerationCommandRecord<YankWorkshopPackageReleaseCommandDataV1>;

export type WorkshopRestorePackageReleaseRecord =
  WorkshopModerationCommandRecord<RestoreWorkshopPackageReleaseCommandDataV1>;

export type WorkshopPackageReleaseModerationPersistenceResult =
  WorkshopModerationWriteResult<
    WorkshopPackageReleaseModerationMutationV1,
    WorkshopReleaseModerationErrorCode
  >;

export type WorkshopPackageReleaseModerationPersistence<Transaction> = Readonly<{
  yankRelease: (
    transaction: Transaction,
    record: WorkshopYankPackageReleaseRecord,
  ) => Promise<WorkshopPackageReleaseModerationPersistenceResult>;
  restoreRelease: (
    transaction: Transaction,
    record: WorkshopRestorePackageReleaseRecord,
  ) => Promise<WorkshopPackageReleaseModerationPersistenceResult>;
}>;
