import 'server-only';

import type {
  ListWorkshopPackageGovernanceQueryV1,
  WorkshopPackageGovernanceReadModelV2,
} from '@/modules/moderation/domain';

export type WorkshopPackageGovernancePersistence<Transaction> = Readonly<{
  listPublishedPackages: (
    transaction: Transaction,
    query: ListWorkshopPackageGovernanceQueryV1,
  ) => Promise<WorkshopPackageGovernanceReadModelV2>;
}>;
