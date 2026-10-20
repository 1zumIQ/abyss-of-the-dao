import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  restoreWorkshopPackageReleaseCommandCodec,
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  workshopPackageReleaseModerationMutationSchemaV1,
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
  type ListWorkshopPackageReleaseGovernanceQueryV1,
  type RestoreWorkshopPackageReleaseCommandV1,
  type WorkshopPackageReleaseGovernanceReadModelV1,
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
  createDrizzleWorkshopPackageReleaseReadPersistence,
} from './drizzle-release-persistence';
import {
  createWorkshopModerationCommandFactory,
  createWorkshopModerationCommandRunner,
  type WorkshopModerationClock,
  type WorkshopModerationCommand,
} from './moderation-command';
import {
  createWorkshopModerationReader,
  type WorkshopModerationSessionVerifier,
} from './moderation-read';
import type {
  WorkshopPackageReleaseModerationPersistence,
  WorkshopPackageReleaseReadPersistence,
} from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageReleaseReadService<Transaction> = Readonly<{
  readPackageReleases: (
    actor: WorkshopActor,
    transaction: Transaction,
    packageRecordId: unknown,
    query: unknown,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
}>;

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

export type WorkshopPackageReleaseReadRequestService = Readonly<{
  readPackageReleases: (
    request: Request,
    packageRecordId: string,
    query: ListWorkshopPackageReleaseGovernanceQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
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

export function createWorkshopPackageReleaseReadService<Transaction>(
  persistence: WorkshopPackageReleaseReadPersistence<Transaction>,
): WorkshopPackageReleaseReadService<Transaction> {
  return Object.freeze({
    async readPackageReleases(actor, transaction, rawPackageRecordId, rawQuery) {
      requireWorkshopCapability(actor, 'moderate_packages');
      const packageRecordId = workshopModerationPackageRecordIdSchema.parse(
        rawPackageRecordId,
      );
      const query = listWorkshopPackageReleaseGovernanceQuerySchemaV1.parse(
        rawQuery,
      );
      const result = await persistence.readPackageReleases(
        transaction,
        packageRecordId,
        query,
      );
      return result === null
        ? null
        : workshopPackageReleaseGovernanceReadModelSchemaV1.parse(result);
    },
  });
}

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
    fail: (code) => new WorkshopReleaseModerationError(code, failureMessages[code]),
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

export function createWorkshopPackageReleaseReadRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  governance: WorkshopPackageReleaseReadService<Transaction>,
  hasVerifiedSession?: WorkshopModerationSessionVerifier,
): WorkshopPackageReleaseReadRequestService {
  const read = createWorkshopModerationReader(identity, {
    authenticationRequired:
      'A verified Discord session is required for Workshop release governance',
    forbidden: 'The current Workshop profile cannot govern package releases',
  }, hasVerifiedSession);
  return Object.freeze({
    readPackageReleases: (request, packageRecordId, query, environment) => read(
      request,
      environment,
      (actor, transaction) => governance.readPackageReleases(
        actor,
        transaction,
        packageRecordId,
        query,
      ),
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

export function createWorkshopPackageReleaseReadRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageReleaseReadRequestService {
  return createWorkshopPackageReleaseReadRequestService(
    requestIdentity,
    createWorkshopPackageReleaseReadService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageReleaseReadPersistence(),
    ),
  );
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
