import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  workshopPackageGovernanceReadModelSchemaV1,
  type ListWorkshopPackageGovernanceQueryV1,
  type WorkshopPackageGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDrizzleWorkshopPackageGovernancePersistence } from './drizzle-governance-persistence';
import {
  createWorkshopModerationReader,
  type WorkshopModerationSessionVerifier,
} from './moderation-read';
import type { WorkshopPackageGovernancePersistence } from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageGovernanceService<Transaction> = Readonly<{
  listPublishedPackages: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: unknown,
  ) => Promise<WorkshopPackageGovernanceReadModelV1>;
}>;

export type WorkshopPackageGovernanceRequestService = Readonly<{
  listPublishedPackages: (
    request: Request,
    query: ListWorkshopPackageGovernanceQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageGovernanceReadModelV1>;
}>;

export function createWorkshopPackageGovernanceService<Transaction>(
  persistence: WorkshopPackageGovernancePersistence<Transaction>,
): WorkshopPackageGovernanceService<Transaction> {
  return Object.freeze({
    async listPublishedPackages(actor, transaction, rawQuery) {
      requireWorkshopCapability(actor, 'moderate_packages');
      const query = listWorkshopPackageGovernanceQuerySchemaV1.parse(rawQuery);
      return workshopPackageGovernanceReadModelSchemaV1.parse(
        await persistence.listPublishedPackages(transaction, query),
      );
    },
  });
}

export function createWorkshopPackageGovernanceRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  governance: WorkshopPackageGovernanceService<Transaction>,
  hasVerifiedSession?: WorkshopModerationSessionVerifier,
): WorkshopPackageGovernanceRequestService {
  const read = createWorkshopModerationReader(identity, {
    authenticationRequired:
      'A verified Discord session is required for Workshop package governance',
    forbidden: 'The current Workshop profile cannot govern published packages',
  }, hasVerifiedSession);
  return Object.freeze({
    listPublishedPackages: (request, query, environment) => read(
      request,
      environment,
      (actor, transaction) => governance.listPublishedPackages(
        actor,
        transaction,
        query,
      ),
    ),
  });
}

export function createWorkshopPackageGovernanceRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageGovernanceRequestService {
  return createWorkshopPackageGovernanceRequestService(
    requestIdentity,
    createWorkshopPackageGovernanceService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageGovernancePersistence(),
    ),
  );
}
