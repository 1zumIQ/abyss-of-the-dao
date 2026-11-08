import 'server-only';

import {
  createDrizzleRegistryReadinessDatabasePort,
  probeWorkshopRegistryReadiness as probeRegistryReadiness,
} from '@daoyuan/registry/server/readiness';

import { withWorkshopDb, resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database';
import { readDymodPublicKeyRegistry } from '@/platform/dymod-keys/public-key-registry';
import { resolveWorkshopPublicationRuntimeConfiguration } from '@/platform/publication/runtime-config';
import {
  createWorkshopRegistryReadinessBlobPort,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';

import type { WorkshopMonitoringEnvironment } from './enablement';

/**
 * Reads one independent, uncached Registry generation through the deployment's
 * durable database lower bound and both Blob provider credentials.
 */
export function probeWorkshopRegistryReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  return probeRegistryReadiness(() => {
    const publication = resolveWorkshopPublicationRuntimeConfiguration(environment);
    const blobConfig = resolveWorkshopBlobProviderConfig(environment);
    return {
      publication,
      blobEnvironment: blobConfig.environment,
      blob: createWorkshopRegistryReadinessBlobPort(blobConfig),
      database: createDrizzleRegistryReadinessDatabasePort(
        resolveWorkshopRuntimeDatabaseConfig(environment).environment,
        (operation) => withWorkshopDb(operation, environment),
      ),
      publicKeys: readDymodPublicKeyRegistry(environment).data,
    };
  });
}
