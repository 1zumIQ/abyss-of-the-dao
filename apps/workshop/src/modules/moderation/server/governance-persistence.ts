import 'server-only';

import type {
  ListWorkshopPackageGovernanceQueryV1,
  WorkshopPackageGovernanceReadModelV1,
} from '@/modules/moderation/domain';

export type WorkshopPackageGovernancePersistence<Transaction> = Readonly<{
  listPublishedPackages: (
    transaction: Transaction,
    query: ListWorkshopPackageGovernanceQueryV1,
  ) => Promise<WorkshopPackageGovernanceReadModelV1>;
}>;
