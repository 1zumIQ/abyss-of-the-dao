import 'server-only';

import type {
  WorkshopConfigurationPresentationV1,
} from '@/modules/configuration/domain';
import type { ResolvedResponseDataV1 } from '@/modules/resolution/domain';

export type WorkshopConfigurationPresentationPort<Transaction> = Readonly<{
  project: (
    transaction: Transaction,
    closure: ResolvedResponseDataV1,
  ) => Promise<WorkshopConfigurationPresentationV1>;
}>;
