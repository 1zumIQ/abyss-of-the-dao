import 'server-only';

import {
  WorkshopIdentityError,
} from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
  hasWorkshopSession,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
  RestoreWorkshopPackageReleaseCommandV1,
  WorkshopPackageReleaseGovernanceReadModelV1,
  WorkshopPackageReleaseModerationMutationV1,
  YankWorkshopPackageReleaseCommandV1,
} from '@/modules/moderation/domain';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/modules/registry/server/metadata-queue-publisher';

import type {
  WorkshopPackageReleaseModerationCommit,
  WorkshopPackageReleaseModerationService,
  WorkshopPackageReleaseReadService,
} from './release-service';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageReleaseSessionVerifier = (
  request: Request,
  environment?: WorkshopEnvironment,
) => Promise<boolean>;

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

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop release governance',
  );
}

function governanceForbidden(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'FORBIDDEN',
    'The current Workshop profile cannot govern package releases',
  );
}

export function createWorkshopPackageReleaseReadRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  governance: WorkshopPackageReleaseReadService<Transaction>,
  hasVerifiedSession: WorkshopPackageReleaseSessionVerifier =
    hasWorkshopSession,
): WorkshopPackageReleaseReadRequestService {
  return Object.freeze({
    async readPackageReleases(request, packageRecordId, query, environment) {
      const outcome = await identity.withExistingActor(
        request,
        (actor, transaction) => governance.readPackageReleases(
          actor,
          transaction,
          packageRecordId,
          query,
        ),
        environment,
      );
      if (outcome) return outcome.result;
      if (await hasVerifiedSession(request, environment)) {
        throw governanceForbidden();
      }
      throw authenticationRequired();
    },
  });
}

export function createWorkshopPackageReleaseModerationRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  moderation: WorkshopPackageReleaseModerationService<Transaction>,
  deferRegistryRequest: (requestId: string) => void =
    deferWorkshopRegistryMetadataRequest,
): WorkshopPackageReleaseModerationRequestService {
  async function mutate(
    request: Request,
    environment: WorkshopEnvironment | undefined,
    operation: Parameters<
      WorkshopRequestIdentity<Transaction>['withMutationActor']
    >[1],
  ): Promise<WorkshopPackageReleaseModerationMutationV1> {
    const outcome = await identity.withMutationActor(
      request,
      operation,
      environment,
    );
    const commit = outcome.result as WorkshopPackageReleaseModerationCommit;
    if (commit.registryRequestId !== null) {
      deferRegistryRequest(commit.registryRequestId);
    }
    return commit.mutation;
  }

  return Object.freeze({
    yankRelease(request, command, environment) {
      return mutate(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await moderation.yankRelease(actor, transaction, command),
        ),
      );
    },

    restoreRelease(request, command, environment) {
      return mutate(
        request,
        environment,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await moderation.restoreRelease(actor, transaction, command),
        ),
      );
    },
  });
}
