import 'server-only';

import { createWorkshopPackageModerationCommands } from '@daoyuan/workshop-governance/moderation/server/package-moderation';
import { createWorkshopReleaseModerationCommands } from '@daoyuan/workshop-governance/moderation/server/release-moderation';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';

// Side-effect free: each Registry producer resolves its database on first use.
export const {
  softDeleteWorkshopPackage,
  restoreWorkshopPackage,
} = createWorkshopPackageModerationCommands(
  createWorkshopRegistryAvailabilityGovernanceProducer(),
);

export const {
  yankWorkshopPackageRelease,
  restoreWorkshopPackageRelease,
} = createWorkshopReleaseModerationCommands(
  createWorkshopRegistryAvailabilityGovernanceProducer(),
);
