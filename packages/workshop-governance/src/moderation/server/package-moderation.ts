import 'server-only';

import {
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  workshopPackageModerationMutationSchemaV1,
  WorkshopModerationError,
  type WorkshopModerationErrorCode,
  type WorkshopPackageModerationMutationV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createDrizzleWorkshopModerationPersistence } from './drizzle-persistence';
import {
  createWorkshopModerationCommandFactory,
  type WorkshopModerationCommand,
} from './moderation-command';
import type { WorkshopModerationPersistence } from './persistence';
import type { WorkshopModerationRegistryAvailability } from './registry-availability';

type Persistence = WorkshopModerationPersistence<WorkshopDatabaseTransaction>;

type PackageModerationCommand = WorkshopModerationCommand<
  WorkshopDatabaseTransaction,
  WorkshopPackageModerationMutationV1,
  Persistence
>;

const failureMessages = Object.freeze({
  PACKAGE_NOT_FOUND: 'The requested published Workshop package does not exist',
  PACKAGE_STATE_CONFLICT: 'The Workshop package moderation state has changed',
  MUTATION_ID_CONFLICT: 'The Workshop moderation mutation ID is already in use',
  MODERATION_DATA_INTEGRITY_FAILED: 'Workshop moderation data is inconsistent',
} as const satisfies Record<WorkshopModerationErrorCode, string>);

/** Package withdrawal and restore commands writing through the given Registry producer. */
export function createWorkshopPackageModerationCommands(
  registryAvailability: WorkshopModerationRegistryAvailability<WorkshopDatabaseTransaction>,
) {
  const command = createWorkshopModerationCommandFactory<
    WorkshopDatabaseTransaction,
    Persistence,
    WorkshopPackageModerationMutationV1,
    WorkshopModerationErrorCode
  >({
    hiddenCode: 'PACKAGE_NOT_FOUND',
    integrityCode: 'MODERATION_DATA_INTEGRITY_FAILED',
    fail: (code, options) => new WorkshopModerationError(code, failureMessages[code], options),
    mutationSchema: workshopPackageModerationMutationSchemaV1,
    persistence: createDrizzleWorkshopModerationPersistence(registryAvailability),
  });

  const softDeleteWorkshopPackage: PackageModerationCommand = command(
    (raw) => softDeleteWorkshopPackageCommandCodec.decode(raw).data,
    (persistence, transaction, record) => persistence.softDeletePackage(transaction, record),
  );

  const restoreWorkshopPackage: PackageModerationCommand = command(
    (raw) => restoreWorkshopPackageCommandCodec.decode(raw).data,
    (persistence, transaction, record) => persistence.restorePackage(transaction, record),
  );

  return Object.freeze({ softDeleteWorkshopPackage, restoreWorkshopPackage });
}
