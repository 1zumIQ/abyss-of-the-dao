import 'server-only';

import {
  restoreWorkshopPackageReleaseCommandCodec,
  workshopPackageReleaseModerationMutationSchemaV1,
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
  type WorkshopPackageReleaseModerationMutationV1,
  type WorkshopReleaseModerationErrorCode,
} from '@/modules/moderation/domain';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createDrizzleWorkshopPackageReleaseModerationPersistence,
} from './drizzle-release-persistence';
import {
  createWorkshopModerationCommandFactory,
  type WorkshopModerationCommand,
} from './moderation-command';
import type { WorkshopPackageReleaseModerationPersistence } from './persistence';

type Persistence = WorkshopPackageReleaseModerationPersistence<WorkshopDatabaseTransaction>;

type ReleaseModerationCommand = WorkshopModerationCommand<
  WorkshopDatabaseTransaction,
  WorkshopPackageReleaseModerationMutationV1,
  Persistence
>;

const failureMessages = Object.freeze({
  RELEASE_NOT_FOUND: 'The requested published Workshop release does not exist',
  RELEASE_STATE_CONFLICT: 'The Workshop release moderation state has changed',
  MUTATION_ID_CONFLICT: 'The Workshop release moderation mutation ID is already in use',
  RELEASE_MODERATION_DATA_INTEGRITY_FAILED:
    'Workshop release moderation data is inconsistent',
} as const satisfies Record<WorkshopReleaseModerationErrorCode, string>);

const command = createWorkshopModerationCommandFactory<
  WorkshopDatabaseTransaction,
  Persistence,
  WorkshopPackageReleaseModerationMutationV1,
  WorkshopReleaseModerationErrorCode
>({
  hiddenCode: 'RELEASE_NOT_FOUND',
  integrityCode: 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
  fail: (code, options) => new WorkshopReleaseModerationError(code, failureMessages[code], options),
  mutationSchema: workshopPackageReleaseModerationMutationSchemaV1,
  // Side-effect free: the Registry producer resolves its database on first use.
  persistence: createDrizzleWorkshopPackageReleaseModerationPersistence(
    createWorkshopRegistryAvailabilityGovernanceProducer(),
  ),
});

export const yankWorkshopPackageRelease: ReleaseModerationCommand = command(
  (raw) => yankWorkshopPackageReleaseCommandCodec.decode(raw).data,
  (persistence, transaction, record) => persistence.yankRelease(transaction, record),
);

export const restoreWorkshopPackageRelease: ReleaseModerationCommand = command(
  (raw) => restoreWorkshopPackageReleaseCommandCodec.decode(raw).data,
  (persistence, transaction, record) => persistence.restoreRelease(transaction, record),
);
