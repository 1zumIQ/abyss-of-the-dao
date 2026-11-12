import 'server-only';

import {
  createWorkshopIdentityRuntime,
} from '@daoyuan/workshop-governance/identity/server/runtime';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@daoyuan/registry/server/governance';
import {
  deferWorkshopRegistryMetadataRequest,
} from '@/platform/registry/metadata-queue-publisher';
import { withWorkshopDb } from '@/platform/database';
import { admitWorkshopApiIdentity } from '@/app/workshop/api/_lib/site-rate-limit';

/**
 * App Router composition leaf for Identity's Registry projection port.
 * It contains no business policy; both modules retain their own ownership.
 */
export function createWorkshopRegistryBackedRequestIdentity() {
  return createWorkshopIdentityRuntime(
    withWorkshopDb,
    createWorkshopRegistryAvailabilityGovernanceProducer(),
    deferWorkshopRegistryMetadataRequest,
    admitWorkshopApiIdentity,
  ).requestIdentity;
}
