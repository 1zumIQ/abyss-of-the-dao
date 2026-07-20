import 'server-only';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { AUTH_SESSION_PRIMARY_ONLY } from '@daoyuan/auth/session/server';
import {
  commitWorkshopProfileMutation,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import type {
  ApplyConfigurationUpgradeCommandV1,
  ConfigurationUpgradePlanResultV1,
  CreateConfigurationCommandV1,
  DeleteConfigurationCommandV1,
  PatchConfigurationCommandV1,
  PlanConfigurationUpgradeCommandV1,
  WorkshopConfigurationBootstrapV1,
  WorkshopConfigurationDeletionResultV1,
  WorkshopConfigurationListDataV1,
  WorkshopConfigurationListQueryV1,
  WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';
import {
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
  DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  decodeWorkshopConfigurationListCursor,
  WorkshopConfigurationError,
  workshopConfigurationListQueryCodec,
} from '@/modules/configuration/domain';

import type { WorkshopConfigurationService } from './service';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopConfigurationRequestService = Readonly<{
  list: (
    request: Request,
    query?: WorkshopConfigurationListQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationListDataV1>;
  get: (
    request: Request,
    configurationId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  bootstrap: (
    request: Request,
    command: CreateConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationBootstrapV1>;
  create: (
    request: Request,
    command: CreateConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  patch: (
    request: Request,
    command: PatchConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  delete: (
    request: Request,
    command: DeleteConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationDeletionResultV1>;
  planUpgrade: (
    request: Request,
    command: PlanConfigurationUpgradeCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ConfigurationUpgradePlanResultV1>;
  applyUpgrade: (
    request: Request,
    command: ApplyConfigurationUpgradeCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
}>;

export type WorkshopConfigurationReadTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
  environment?: WorkshopEnvironment,
) => Promise<Result>;

export type WorkshopConfigurationSessionVerifier = (
  request: Request,
  environment?: WorkshopEnvironment,
) => Promise<boolean>;

const hasVerifiedPrimarySession: WorkshopConfigurationSessionVerifier = async (
  request,
  environment = process.env,
) => (await readVerifiedAuthSession(request, environment, {
  sources: AUTH_SESSION_PRIMARY_ONLY,
})) !== null;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop configurations',
  );
}

export function createWorkshopConfigurationRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  configurations: WorkshopConfigurationService<Transaction>,
  options: Readonly<{
    runReadTransaction: WorkshopConfigurationReadTransactionRunner<Transaction>;
    hasVerifiedSession?: WorkshopConfigurationSessionVerifier;
  }>,
): WorkshopConfigurationRequestService {
  const hasVerifiedSession = options.hasVerifiedSession ?? hasVerifiedPrimarySession;

  async function readExisting<Result>(
    request: Request,
    operation: Parameters<WorkshopRequestIdentity<Transaction>['withExistingActor']>[1],
    environment: WorkshopEnvironment | undefined,
  ): Promise<Result | null> {
    const outcome = await identity.withExistingActor(request, operation, environment);
    return outcome ? outcome.result as Result : null;
  }

  async function assertAuthenticated(
    request: Request,
    environment: WorkshopEnvironment | undefined,
  ): Promise<void> {
    if (!await hasVerifiedSession(request, environment)) throw authenticationRequired();
  }

  async function mutate<Result>(
    request: Request,
    operation: (
      actor: Parameters<Parameters<
        WorkshopRequestIdentity<Transaction>['withMutationActor']
      >[1]>[0],
      transaction: Transaction,
    ) => Promise<Result>,
    environment: WorkshopEnvironment | undefined,
  ): Promise<Result> {
    const outcome = await identity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await operation(actor, transaction),
      ),
      environment,
    );
    return outcome.result;
  }

  return Object.freeze({
    async list(
      request,
      query = workshopConfigurationListQueryCodec.encode({
        cursor: null,
        limit: DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
      }),
      environment,
    ) {
      const decodedQuery = workshopConfigurationListQueryCodec.decode(query);
      if (decodedQuery.data.cursor) {
        decodeWorkshopConfigurationListCursor(decodedQuery.data.cursor);
      }
      const result = await readExisting<WorkshopConfigurationListDataV1>(
        request,
        (actor, transaction) => configurations.list(actor, transaction, query),
        environment,
      );
      if (result) return result;
      await assertAuthenticated(request, environment);
      return {
        configurations: [],
        nextCursor: null,
        quota: {
          activeConfigurationCount: 0,
          persistedEnvelopeBytes: 0,
          maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
          maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
          exceeded: false,
        },
      };
    },
    async get(request, configurationId, environment) {
      const result = await readExisting<WorkshopConfigurationReadModelV1>(
        request,
        (actor, transaction) => configurations.get(
          actor,
          transaction,
          configurationId,
        ),
        environment,
      );
      if (result) return result;
      await assertAuthenticated(request, environment);
      throw new WorkshopConfigurationError(
        'CONFIGURATION_NOT_FOUND',
        'The requested Workshop configuration does not exist',
      );
    },
    async bootstrap(request, command, environment) {
      await assertAuthenticated(request, environment);
      return options.runReadTransaction(
        (transaction) => configurations.bootstrap(transaction, command),
        environment,
      );
    },
    create(request, command, environment) {
      return mutate(
        request,
        (actor, transaction) => configurations.create(actor, transaction, command),
        environment,
      );
    },
    patch(request, command, environment) {
      return mutate(
        request,
        (actor, transaction) => configurations.patch(actor, transaction, command),
        environment,
      );
    },
    delete(request, command, environment) {
      return mutate(
        request,
        (actor, transaction) => configurations.delete(actor, transaction, command),
        environment,
      );
    },
    async planUpgrade(request, command, environment) {
      const result = await readExisting<ConfigurationUpgradePlanResultV1>(
        request,
        (actor, transaction) => configurations.planUpgrade(actor, transaction, command),
        environment,
      );
      if (result) return result;
      await assertAuthenticated(request, environment);
      throw new WorkshopConfigurationError(
        'CONFIGURATION_NOT_FOUND',
        'The requested Workshop configuration does not exist',
      );
    },
    applyUpgrade(request, command, environment) {
      return mutate(
        request,
        (actor, transaction) => configurations.applyUpgrade(actor, transaction, command),
        environment,
      );
    },
  });
}
