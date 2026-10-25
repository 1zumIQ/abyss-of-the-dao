import 'server-only';

import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client, type ClientConfig } from 'pg';

import * as schema from '@daoyuan/database/workshop/schema';
import {
  type WorkshopDatabaseSessionFactory,
} from '@daoyuan/database/workshop/contract';
import {
  WorkshopDatabaseConfigurationError,
} from '@daoyuan/database/workshop/contract';
import {
  resolveWorkshopProviderDatabaseConfig,
} from './database-config';

type WorkshopPgClientFactory = (config: ClientConfig) => Client;

function resolveHyperdriveConnectionString(
  binding: Hyperdrive | undefined,
): string | null {
  return typeof binding?.connectionString === 'string'
    && binding.connectionString.length > 0
    ? binding.connectionString
    : null;
}

/** One database binding per Worker deployment; its module cache has the same scope. */
export function resolveWorkshopDatabaseCacheNamespace(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const config = resolveWorkshopProviderDatabaseConfig(environment);
  if (!env.WORKSHOP_DATABASE) {
    throw new WorkshopDatabaseConfigurationError(config.environment, 'WORKSHOP_DATABASE');
  }
  // Hyperdrive connection strings contain generated hosts and credentials.
  // Database identity/revision, read in the transaction, completes this key.
  return `cloudflare:${config.environment}:WORKSHOP_DATABASE`;
}

export function createCloudflareWorkshopDatabaseSessionFactory(
  resolveBinding: () => Hyperdrive | undefined = () => env.WORKSHOP_DATABASE,
  createClient: WorkshopPgClientFactory = (config) => new Client(config),
): WorkshopDatabaseSessionFactory {
  return async function openCloudflareWorkshopDatabaseSession(environment) {
    const config = resolveWorkshopProviderDatabaseConfig(environment);
    const connectionString = resolveHyperdriveConnectionString(resolveBinding());
    if (!connectionString) {
      throw new WorkshopDatabaseConfigurationError(
        config.environment,
        'WORKSHOP_DATABASE',
      );
    }

    const client = createClient({ connectionString });
    await client.connect();
    return Object.freeze({
      db: drizzle(client, { schema }),
      // Workers cleans up this edge connection at invocation completion while
      // Hyperdrive retains the origin pool. Calling end() is unnecessary.
      close: () => Promise.resolve(),
    });
  };
}

export const openWorkshopDatabaseSession =
  createCloudflareWorkshopDatabaseSessionFactory();
