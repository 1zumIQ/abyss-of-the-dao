import 'server-only';

import {
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  workshopPackageModerationMutationSchemaV1,
  WorkshopModerationError,
  type WorkshopModerationErrorCode,
  type WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopModerationPersistence } from './drizzle-persistence';
import {
  createWorkshopModerationCommandFactory,
  type WorkshopModerationCommand,
} from './moderation-command';
import type { WorkshopModerationPersistence } from './persistence';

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
  // Side-effect free: the Registry producer resolves its database on first use.
  persistence: createDrizzleWorkshopModerationPersistence(
    createWorkshopRegistryAvailabilityGovernanceProducer(),
  ),
});

export const softDeleteWorkshopPackage: PackageModerationCommand = command(
  (raw) => softDeleteWorkshopPackageCommandCodec.decode(raw).data,
  (persistence, transaction, record) => persistence.softDeletePackage(transaction, record),
);

export const restoreWorkshopPackage: PackageModerationCommand = command(
  (raw) => restoreWorkshopPackageCommandCodec.decode(raw).data,
  (persistence, transaction, record) => persistence.restorePackage(transaction, record),
);
