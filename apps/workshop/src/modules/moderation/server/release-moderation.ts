import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  restoreWorkshopPackageReleaseCommandCodec,
  workshopPackageReleaseModerationMutationSchemaV1,
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
  type RestoreWorkshopPackageReleaseCommandV1,
  type WorkshopPackageReleaseModerationMutationV1,
  type WorkshopReleaseModerationErrorCode,
  type YankWorkshopPackageReleaseCommandV1,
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
  createWorkshopModerationCommandRunner,
  type WorkshopModerationClock,
  type WorkshopModerationCommand,
} from './moderation-command';
import type {
  WorkshopPackageReleaseModerationPersistence,
} from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageReleaseModerationService<Transaction> = Readonly<{
  yankRelease: WorkshopModerationCommand<
    Transaction,
    WorkshopPackageReleaseModerationMutationV1
  >;
  restoreRelease: WorkshopModerationCommand<
    Transaction,
    WorkshopPackageReleaseModerationMutationV1
  >;
}>;

export type WorkshopPackageReleaseModerationRequestService = Readonly<{
  yankRelease: (
    request: Request,
    command: YankWorkshopPackageReleaseCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageReleaseModerationMutationV1>;
  restoreRelease: (
    request: Request,
    command: RestoreWorkshopPackageReleaseCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageReleaseModerationMutationV1>;
}>;

const failureMessages = Object.freeze({
  RELEASE_NOT_FOUND: 'The requested published Workshop release does not exist',
  RELEASE_STATE_CONFLICT: 'The Workshop release moderation state has changed',
  MUTATION_ID_CONFLICT: 'The Workshop release moderation mutation ID is already in use',
  RELEASE_MODERATION_DATA_INTEGRITY_FAILED:
    'Workshop release moderation data is inconsistent',
} as const satisfies Record<WorkshopReleaseModerationErrorCode, string>);

export function createWorkshopPackageReleaseModerationService<Transaction>(
  persistence: WorkshopPackageReleaseModerationPersistence<Transaction>,
  now: WorkshopModerationClock = () => new Date(),
): WorkshopPackageReleaseModerationService<Transaction> {
  const command = createWorkshopModerationCommandFactory<
    Transaction,
    WorkshopPackageReleaseModerationMutationV1,
    WorkshopReleaseModerationErrorCode
  >({
    hiddenCode: 'RELEASE_NOT_FOUND',
    integrityCode: 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
    fail: (code, options) => new WorkshopReleaseModerationError(code, failureMessages[code], options),
    mutationSchema: workshopPackageReleaseModerationMutationSchemaV1,
    now,
  });
  return Object.freeze({
    yankRelease: command(
      (raw) => yankWorkshopPackageReleaseCommandCodec.decode(raw).data,
      (transaction, record) => persistence.yankRelease(transaction, record),
    ),
    restoreRelease: command(
      (raw) => restoreWorkshopPackageReleaseCommandCodec.decode(raw).data,
      (transaction, record) => persistence.restoreRelease(transaction, record),
    ),
  });
}

export function createWorkshopPackageReleaseModerationRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  moderation: WorkshopPackageReleaseModerationService<Transaction>,
  deferRegistryRequest?: (requestId: string) => void,
): WorkshopPackageReleaseModerationRequestService {
  const run = createWorkshopModerationCommandRunner(identity, deferRegistryRequest);
  return Object.freeze({
    yankRelease: (request, command, environment) => run(
      moderation.yankRelease,
      request,
      command,
      environment,
    ),
    restoreRelease: (request, command, environment) => run(
      moderation.restoreRelease,
      request,
      command,
      environment,
    ),
  });
}

export function createWorkshopPackageReleaseModerationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: WorkshopEnvironment = process.env,
): WorkshopPackageReleaseModerationRequestService {
  return createWorkshopPackageReleaseModerationRequestService(
    requestIdentity,
    createWorkshopPackageReleaseModerationService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageReleaseModerationPersistence(
        createWorkshopRegistryAvailabilityGovernanceProducer(environment),
      ),
    ),
  );
}
