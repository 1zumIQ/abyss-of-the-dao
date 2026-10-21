import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  workshopPackageModerationMutationSchemaV1,
  WorkshopModerationError,
  type RestoreWorkshopPackageCommandV1,
  type SoftDeleteWorkshopPackageCommandV1,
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
  createWorkshopModerationCommandRunner,
  type WorkshopModerationClock,
  type WorkshopModerationCommand,
} from './moderation-command';
import type { WorkshopModerationPersistence } from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopModerationService<Transaction> = Readonly<{
  softDeletePackage: WorkshopModerationCommand<
    Transaction,
    WorkshopPackageModerationMutationV1
  >;
  restorePackage: WorkshopModerationCommand<
    Transaction,
    WorkshopPackageModerationMutationV1
  >;
}>;

export type WorkshopModerationRequestService = Readonly<{
  softDeletePackage: (
    request: Request,
    command: SoftDeleteWorkshopPackageCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageModerationMutationV1>;
  restorePackage: (
    request: Request,
    command: RestoreWorkshopPackageCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageModerationMutationV1>;
}>;

const failureMessages = Object.freeze({
  PACKAGE_NOT_FOUND: 'The requested published Workshop package does not exist',
  PACKAGE_STATE_CONFLICT: 'The Workshop package moderation state has changed',
  MUTATION_ID_CONFLICT: 'The Workshop moderation mutation ID is already in use',
  MODERATION_DATA_INTEGRITY_FAILED: 'Workshop moderation data is inconsistent',
} as const satisfies Record<WorkshopModerationErrorCode, string>);

export function createWorkshopModerationService<Transaction>(
  persistence: WorkshopModerationPersistence<Transaction>,
  now: WorkshopModerationClock = () => new Date(),
): WorkshopModerationService<Transaction> {
  const command = createWorkshopModerationCommandFactory<
    Transaction,
    WorkshopPackageModerationMutationV1,
    WorkshopModerationErrorCode
  >({
    hiddenCode: 'PACKAGE_NOT_FOUND',
    integrityCode: 'MODERATION_DATA_INTEGRITY_FAILED',
    fail: (code, options) => new WorkshopModerationError(code, failureMessages[code], options),
    mutationSchema: workshopPackageModerationMutationSchemaV1,
    now,
  });
  return Object.freeze({
    softDeletePackage: command(
      (raw) => softDeleteWorkshopPackageCommandCodec.decode(raw).data,
      (transaction, record) => persistence.softDeletePackage(transaction, record),
    ),
    restorePackage: command(
      (raw) => restoreWorkshopPackageCommandCodec.decode(raw).data,
      (transaction, record) => persistence.restorePackage(transaction, record),
    ),
  });
}

export function createWorkshopModerationRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  moderation: WorkshopModerationService<Transaction>,
  deferRegistryRequest?: (requestId: string) => void,
): WorkshopModerationRequestService {
  const run = createWorkshopModerationCommandRunner(identity, deferRegistryRequest);
  return Object.freeze({
    softDeletePackage: (request, command, environment) => run(
      moderation.softDeletePackage,
      request,
      command,
      environment,
    ),
    restorePackage: (request, command, environment) => run(
      moderation.restorePackage,
      request,
      command,
      environment,
    ),
  });
}

export function createWorkshopModerationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopModerationRequestService {
  return createWorkshopModerationRequestService(
    requestIdentity,
    createWorkshopModerationService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopModerationPersistence(
        createWorkshopRegistryAvailabilityGovernanceProducer(),
      ),
    ),
  );
}
