import 'server-only';

import { neonConfig, Pool } from '@neondatabase/serverless';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import WebSocket from 'ws';

import * as schema from '@/platform/database/schema';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  type WorkshopRuntimeDatabaseConfig,
} from './runtime-config';

export type WorkshopDatabase = NeonDatabase<typeof schema>;

/** Shared transaction shape; feature modules must not import it from Identity. */
export type WorkshopDatabaseTransaction = Parameters<
  Parameters<WorkshopDatabase['transaction']>[0]
>[0];

export type WorkshopDatabaseSession = Readonly<{
  db: WorkshopDatabase;
  close: () => Promise<void>;
}>;

export type WorkshopDatabaseSessionFactory = (
  config: WorkshopRuntimeDatabaseConfig,
) => WorkshopDatabaseSession;

export type WorkshopDatabaseExecutor = <Result>(
  operation: (database: WorkshopDatabase) => Promise<Result>,
) => Promise<Result>;

function openNeonSession(config: WorkshopRuntimeDatabaseConfig): WorkshopDatabaseSession {
  neonConfig.webSocketConstructor = WebSocket;
  const pool = new Pool({
    connectionString: config.connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 5_000,
  });
  return Object.freeze({
    db: drizzle(pool, { schema }),
    close: () => pool.end(),
  });
}

export function createWorkshopDatabaseExecutor(
  openSession: WorkshopDatabaseSessionFactory = openNeonSession,
) {
  return async function withDatabase<Result>(
    operation: (database: WorkshopDatabase) => Promise<Result>,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<Result> {
    const config = resolveWorkshopRuntimeDatabaseConfig(environment);
    const session = openSession(config);
    try {
      return await operation(session.db);
    } finally {
      await session.close();
    }
  };
}

/** Opens no connection until the returned Drizzle client executes its first query. */
export function getWorkshopDb(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopDatabaseSession {
  return openNeonSession(resolveWorkshopRuntimeDatabaseConfig(environment));
}

/** Preferred request-scoped API; always closes the Neon Pool. */
export const withWorkshopDb = createWorkshopDatabaseExecutor();
