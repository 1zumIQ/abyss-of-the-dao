import 'server-only';

import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  RestoreWorkshopPackageCommandRead,
  SoftDeleteWorkshopPackageCommandRead,
  WorkshopPackageModerationMutationV2,
} from '@/modules/moderation/domain';

type WorkshopModerationMutationRecord = Readonly<{
  actor: WorkshopActor;
  auditEventId: string;
  createOccurredAt: () => string;
}>;

export type WorkshopSoftDeletePackageRecord = WorkshopModerationMutationRecord & Readonly<{
  command: SoftDeleteWorkshopPackageCommandRead;
}>;

export type WorkshopRestorePackageRecord = WorkshopModerationMutationRecord & Readonly<{
  command: RestoreWorkshopPackageCommandRead;
}>;

export type WorkshopModerationPersistenceFailureCode =
  | 'PACKAGE_NOT_FOUND'
  | 'PACKAGE_STATE_CONFLICT'
  | 'MUTATION_ID_CONFLICT'
  | 'MODERATION_DATA_INTEGRITY_FAILED';

export type WorkshopModerationPersistenceResult =
  | Readonly<{ ok: true; value: WorkshopPackageModerationMutationV2 }>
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
