import 'server-only';

import {
  listWorkshopPackageGovernanceQuerySchemaV1,
  workshopPackageGovernanceReadModelSchemaV2,
  type WorkshopPackageGovernanceReadModelV2,
} from '@/modules/moderation/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';

import type { WorkshopPackageGovernancePersistence } from './governance-persistence';

export type WorkshopPackageGovernanceService<Transaction> = Readonly<{
  listPublishedPackages: (
    actor: WorkshopActor,
    transaction: Transaction,
    query: unknown,
  ) => Promise<WorkshopPackageGovernanceReadModelV2>;
}>;

export function createWorkshopPackageGovernanceService<Transaction>(
  persistence: WorkshopPackageGovernancePersistence<Transaction>,
): WorkshopPackageGovernanceService<Transaction> {
  return Object.freeze({
    async listPublishedPackages(actor, transaction, rawQuery) {
      requireWorkshopCapability(actor, 'moderate_packages');
      const query = listWorkshopPackageGovernanceQuerySchemaV1.parse(rawQuery);
      return workshopPackageGovernanceReadModelSchemaV2.parse(
        await persistence.listPublishedPackages(transaction, query),
      );
    },
  });
}
