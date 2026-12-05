import 'server-only';

import {
  createWorkshopRegistryPublicationRuntime,
  type WorkshopRegistryPublicationRuntime,
} from '@/platform/registry/publication-runtime';

import { createDrizzleWorkshopPublicationPersistence } from '@daoyuan/publication/server/drizzle-persistence';
import { workshopRegistryPublicationBusinessPort } from '@daoyuan/publication/server/registry-publication-business-port';
import { registryPublicationHandoff } from '@daoyuan/registry/server/publication/handoff';
import { resolveWorkshopPublicationRuntimeComponents } from './runtime-configuration';

function createWorkshopPublicationRegistryRuntime(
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
    publicationPersistence: createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff),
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
