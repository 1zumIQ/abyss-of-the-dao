import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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

/**
 * Hyperdrive answers the client handshake itself, opens an origin connection
 * within 15 seconds and terminates a statement after 60 seconds (Hyperdrive
 * limits), so those are the connection and statement bounds. A call still
 * unanswered past them has lost its Worker egress socket without a close: the
 * client fails it rather than wait for the runtime to sever the socket.
 * A failed query's rollback waits once more, so one operation on a dead socket
 * fails within twice the query timeout.
 */
const HYPERDRIVE_CLIENT_TIMEOUTS = Object.freeze({
  connectionTimeoutMillis: 15_000,
  query_timeout: 75_000,
});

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
  return function openCloudflareWorkshopDatabaseSession(environment) {
    return runPromise(Effect.gen(function* () {
      const config = resolveWorkshopProviderDatabaseConfig(environment);
      const connectionString = resolveHyperdriveConnectionString(resolveBinding());
      if (!connectionString) {
        return yield* Effect.fail(new WorkshopDatabaseConfigurationError(
          config.environment,
          'WORKSHOP_DATABASE',
        ));
      }

      const client = createClient({ connectionString, ...HYPERDRIVE_CLIENT_TIMEOUTS });
      yield* portStep(() => client.connect());
      return Object.freeze({
        db: drizzle(client, { schema }),
        // Workers cleans up this edge connection at invocation completion while
        // Hyperdrive retains the origin pool. Calling end() is unnecessary.
        close: () => Promise.resolve(),
      });
    }));
  };
}

export const openWorkshopDatabaseSession =
  createCloudflareWorkshopDatabaseSessionFactory();
