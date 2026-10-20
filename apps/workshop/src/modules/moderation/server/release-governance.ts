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
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  type ListWorkshopPackageReleaseGovernanceQueryV1,
  type WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import {
  createDrizzleWorkshopPackageReleaseReadPersistence,
} from './drizzle-release-governance-persistence';
import {
  createWorkshopModerationReader,
  type WorkshopModerationSessionVerifier,
} from './moderation-read';
import type { WorkshopPackageReleaseReadPersistence } from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WorkshopPackageReleaseReadService<Transaction> = Readonly<{
  readPackageReleases: (
    actor: WorkshopActor,
    transaction: Transaction,
    packageRecordId: unknown,
    query: unknown,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
}>;

export type WorkshopPackageReleaseReadRequestService = Readonly<{
  readPackageReleases: (
    request: Request,
    packageRecordId: string,
    query: ListWorkshopPackageReleaseGovernanceQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
}>;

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
