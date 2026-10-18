import 'server-only';

import {
  createWorkshopRegistryPublicationRuntime,
  type WorkshopRegistryPublicationRuntime,
} from '@/modules/registry/server/publication/runtime';

import { createDrizzleWorkshopPublicationPersistence } from './drizzle-persistence';
import { workshopRegistryPublicationBusinessPort } from './registry-publication-business-port';
import { resolveWorkshopPublicationRuntimeConfiguration } from './runtime-config';
import { assertWorkshopPublicationSigningKeyIsolation } from './runtime-key-isolation';

export function createWorkshopPublicationRegistryRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryPublicationRuntime {
  const publication = resolveWorkshopPublicationRuntimeConfiguration(environment);
  return createWorkshopRegistryPublicationRuntime({
    ...publication,
    publicationPersistence: createDrizzleWorkshopPublicationPersistence(),
    publicationBusiness: workshopRegistryPublicationBusinessPort,
    assertSigningKeyIsolation: assertWorkshopPublicationSigningKeyIsolation,
  }, environment);
}

let runtime: WorkshopRegistryPublicationRuntime | undefined;

/** Publication owns the cross-module Registry publication composition. */
export function getWorkshopPublicationRegistryRuntime():
WorkshopRegistryPublicationRuntime {
  runtime ??= createWorkshopPublicationRegistryRuntime();
  return runtime;
}

export function getWorkshopRegistryPublicationWorkflowStepService() {
  return getWorkshopPublicationRegistryRuntime().stepService;
}

export function getWorkshopRegistryMetadataQueueDrainer() {
  return getWorkshopPublicationRegistryRuntime().metadataQueueDrainer;
}

export function getWorkshopRegistryMaintenanceService() {
  return getWorkshopPublicationRegistryRuntime().maintenanceService;
}
