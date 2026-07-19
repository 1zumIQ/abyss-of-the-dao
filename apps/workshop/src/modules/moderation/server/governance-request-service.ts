import 'server-only';

import {
  WorkshopIdentityError,
} from '@/modules/identity/domain';
import {
  hasWorkshopPrimarySession,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import type {
  ListWorkshopPackageGovernanceQueryV1,
  WorkshopPackageGovernanceReadModelV1,
} from '@/modules/moderation/domain';

import type { WorkshopPackageGovernanceService } from './governance-service';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageGovernanceSessionVerifier = (
  request: Request,
  environment?: WorkshopEnvironment,
) => Promise<boolean>;

export type WorkshopPackageGovernanceRequestService = Readonly<{
  listPublishedPackages: (
    request: Request,
    query: ListWorkshopPackageGovernanceQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageGovernanceReadModelV1>;
}>;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop package governance',
  );
}

function governanceForbidden(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'FORBIDDEN',
    'The current Workshop profile cannot govern published packages',
  );
}

export function createWorkshopPackageGovernanceRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  governance: WorkshopPackageGovernanceService<Transaction>,
  hasVerifiedSession: WorkshopPackageGovernanceSessionVerifier = hasWorkshopPrimarySession,
): WorkshopPackageGovernanceRequestService {
  return Object.freeze({
    async listPublishedPackages(request, query, environment) {
      const outcome = await identity.withExistingActor(
        request,
        (actor, transaction) => governance.listPublishedPackages(
          actor,
          transaction,
          query,
        ),
        environment,
      );
      if (outcome) return outcome.result;
      if (await hasVerifiedSession(request, environment)) throw governanceForbidden();
      throw authenticationRequired();
    },
  });
}
