import 'server-only';

import {
  createWorkshopRegistryPublicationRuntime,
  type WorkshopRegistryPublicationRuntime,
} from '@/platform/registry/publication-runtime';

import { createDrizzleWorkshopPublicationPersistence } from '@daoyuan/publication/server/drizzle-persistence';
import { registryPublicationHandoff } from '@daoyuan/registry/server/publication/handoff';
import { resolveWorkshopPublicationRuntimeComponents } from './runtime-configuration';

function createWorkshopPublicationRegistryRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryPublicationRuntime {
  const { blob, signing } = resolveWorkshopPublicationRuntimeComponents(environment);
  return createWorkshopRegistryPublicationRuntime({
    blob,
    signing,
    publicationPersistence: createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff),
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
