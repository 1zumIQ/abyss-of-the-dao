import 'server-only';

import {
  createWorkshopIdentityRuntime,
} from '@daoyuan/workshop-governance/identity/server/runtime';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/modules/registry/server/metadata-queue-publisher';
import { withWorkshopDb } from '@/platform/database';

/**
 * App Router composition leaf for Identity's Registry projection port.
 * It contains no business policy; both modules retain their own ownership.
 */
export function createWorkshopRegistryBackedRequestIdentity() {
  return createWorkshopIdentityRuntime(
    withWorkshopDb,
    createWorkshopRegistryAvailabilityGovernanceProducer(),
    deferWorkshopRegistryMetadataRequest,
  ).requestIdentity;
}
