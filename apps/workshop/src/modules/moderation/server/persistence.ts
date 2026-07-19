import 'server-only';

import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  RestoreWorkshopPackageCommandV1,
  SoftDeleteWorkshopPackageCommandV1,
  WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';

type WorkshopModerationMutationRecord = Readonly<{
  actor: WorkshopActor;
  auditEventId: string;
  occurredAt: string;
}>;

export type WorkshopSoftDeletePackageRecord = WorkshopModerationMutationRecord & Readonly<{
  command: SoftDeleteWorkshopPackageCommandV1;
}>;

export type WorkshopRestorePackageRecord = WorkshopModerationMutationRecord & Readonly<{
  command: RestoreWorkshopPackageCommandV1;
}>;

export type WorkshopModerationPersistenceFailureCode =
  | 'PACKAGE_NOT_FOUND'
  | 'PACKAGE_STATE_CONFLICT'
  | 'MODERATION_DATA_INTEGRITY_FAILED';

export type WorkshopModerationPersistenceResult =
  | Readonly<{ ok: true; value: WorkshopPackageModerationMutationV1 }>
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
