import 'server-only';

import {
  createDrizzleRegistryReadinessDatabasePort,
  probeWorkshopRegistryReadiness as probeRegistryReadiness,
} from '@daoyuan/registry/server/readiness';

import { resolveWorkshopDatabaseEnvironment } from '@daoyuan/database/workshop/contract';
import { withWorkshopDb } from '@/platform/database';
import { readDymodPublicKeyRegistry } from '@/platform/dymod-keys/public-key-registry';
import { createWorkshopRegistryReadinessBlobPort } from '#workshop/provider/blob';
import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';

/**
 * Reads one independent, uncached Registry generation through the deployment's
 * durable database lower bound and both Blob provider credentials.
 */
export function probeWorkshopRegistryReadiness(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  return probeRegistryReadiness(() => {
    const blobConfig = resolveWorkshopR2RuntimeConfig(environment);
    return {
      publication: {
        environment: blobConfig.environment,
        trustDomain: blobConfig.environment,
        publicOrigin: blobConfig.publicOrigin,
      },
      blobEnvironment: blobConfig.environment,
      blob: createWorkshopRegistryReadinessBlobPort(blobConfig),
      database: createDrizzleRegistryReadinessDatabasePort(
        resolveWorkshopDatabaseEnvironment(environment),
        (operation) => withWorkshopDb(operation, environment),
      ),
      publicKeys: readDymodPublicKeyRegistry(environment).data,
    };
  });
}
