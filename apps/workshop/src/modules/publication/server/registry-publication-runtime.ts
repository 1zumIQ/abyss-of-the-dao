import 'server-only';

import {
  createWorkshopRegistryPublicationRuntime,
  type WorkshopRegistryPublicationRuntime,
} from '@/modules/registry/server/publication/runtime';

import { createDrizzleWorkshopPublicationPersistence } from './drizzle-persistence';
import { workshopRegistryPublicationBusinessPort } from './registry-publication-business-port';
import { resolveWorkshopPublicationRuntimeComponents } from './runtime-configuration';

export function createWorkshopPublicationRegistryRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryPublicationRuntime {
  const {
    publication,
    blob,
    signing,
  } = resolveWorkshopPublicationRuntimeComponents(environment);
  return createWorkshopRegistryPublicationRuntime({
    publicOrigin: publication.publicOrigin,
    blob,
    signing,
    publicationPersistence: createDrizzleWorkshopPublicationPersistence(),
    publicationBusiness: workshopRegistryPublicationBusinessPort,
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
