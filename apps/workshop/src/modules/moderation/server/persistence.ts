import 'server-only';

import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  RestoreWorkshopPackageCommandDataV1,
  SoftDeleteWorkshopPackageCommandDataV1,
  WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';

type WorkshopModerationMutationRecord = Readonly<{
  actor: WorkshopActor;
  createOccurredAt: () => string;
}>;

export type WorkshopSoftDeletePackageRecord = WorkshopModerationMutationRecord & Readonly<{
  command: SoftDeleteWorkshopPackageCommandDataV1;
}>;

export type WorkshopRestorePackageRecord = WorkshopModerationMutationRecord & Readonly<{
  command: RestoreWorkshopPackageCommandDataV1;
}>;

export type WorkshopModerationPersistenceFailureCode =
  | 'PACKAGE_NOT_FOUND'
  | 'PACKAGE_STATE_CONFLICT'
  | 'MUTATION_ID_CONFLICT'
  | 'MODERATION_DATA_INTEGRITY_FAILED';

export type WorkshopModerationPersistenceResult =
  | Readonly<{
      ok: true;
      value: WorkshopPackageModerationMutationV1;
      registryRequestId: string | null;
    }>
  | Readonly<{ ok: false; code: WorkshopModerationPersistenceFailureCode }>;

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
