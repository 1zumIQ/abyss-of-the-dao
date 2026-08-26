import 'server-only';

import {
  createWorkshopIdentityRuntime,
} from '@/modules/identity/server/runtime';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/modules/registry/server/metadata-queue-publisher';

/**
 * App Router composition leaf for Identity's Registry projection port.
 * It contains no business policy; both modules retain their own ownership.
 */
export function createWorkshopRegistryBackedRequestIdentity() {
  return createWorkshopIdentityRuntime(
    createWorkshopRegistryAvailabilityGovernanceProducer(),
    deferWorkshopRegistryMetadataRequest,
  ).requestIdentity;
}
