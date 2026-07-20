import 'server-only';

import {
  createMaterializedArtifactRedirectLoader,
  getWorkshopMaterializedRegistryRuntime,
  type MaterializedRegistryReader,
} from '@/modules/registry/server';

import {
  createWorkshopRegistryArtifactHttpHandler,
  type WorkshopRegistryArtifactHandlerDependencies,
} from './artifact-handler';

type MaterializedArtifactRuntimeHandlerDependencies = Readonly<{
  environment: WorkshopRegistryArtifactHandlerDependencies['environment'];
  loadSnapshot: MaterializedRegistryReader;
  now?: () => number;
}>;

/**
 * Composes the compatibility redirect over one verified Registry generation.
 * The injected snapshot reader is the only request-time data dependency.
 */
export function createWorkshopMaterializedRegistryArtifactHttpHandler(
  dependencies: MaterializedArtifactRuntimeHandlerDependencies,
) {
  const loadArtifactRedirect = createMaterializedArtifactRedirectLoader({
    loadSnapshot: dependencies.loadSnapshot,
    now: dependencies.now,
  });

  return createWorkshopRegistryArtifactHttpHandler({
    environment: dependencies.environment,
    getArtifactRedirect: (_request, input) => loadArtifactRedirect(input),
  });
}

export const workshopMaterializedRegistryArtifactHttpHandler =
  createWorkshopMaterializedRegistryArtifactHttpHandler({
    environment: process.env,
    loadSnapshot: () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
  });
