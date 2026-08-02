import 'server-only';

import { neonConfig, Pool, type PoolConfig } from '@neondatabase/serverless';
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
  onFatal?: (listener: () => void) => () => void;
}>;

export type WorkshopDatabaseSessionFactory = (
  config: WorkshopRuntimeDatabaseConfig,
) => WorkshopDatabaseSession;

export type WorkshopDatabaseExecutor = <Result>(
  operation: (database: WorkshopDatabase) => Promise<Result>,
  environment?: Readonly<Record<string, string | undefined>>,
) => Promise<Result>;

/**
 * Per runtime database in a warm module instance: permits modest request
 * concurrency while bounding the selected database to four pooled Neon clients.
 * This is intentionally not an env setting, so every deployment uses the same
 * reviewed connection budget.
 */
export const WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS = 4;

type WorkshopNeonPoolFactory = (config: PoolConfig) => Pool;

export function createWorkshopNeonSessionFactory(
  createPool: WorkshopNeonPoolFactory = (config) => new Pool(config),
): WorkshopDatabaseSessionFactory {
  return function openNeonSession(
    config: WorkshopRuntimeDatabaseConfig,
  ): WorkshopDatabaseSession {
    neonConfig.webSocketConstructor = WebSocket;
    const pool = createPool({
      connectionString: config.connectionString,
      max: WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 5_000,
    });
    return Object.freeze({
      db: drizzle(pool, { schema }),
      close: () => pool.end(),
      onFatal: (listener: () => void) => {
        pool.on('error', listener);
        return () => {
          pool.off('error', listener);
        };
      },
    });
  };
}

const openNeonSession = createWorkshopNeonSessionFactory();

type ReusableWorkshopDatabaseSession = {
  activeLeases: number;
  closePromise?: Promise<void>;
  readonly config: WorkshopRuntimeDatabaseConfig;
  readonly session: WorkshopDatabaseSession;
  removeFatalListener?: () => void;
  retired: boolean;
};

function hasExactDatabaseConfig(
  entry: ReusableWorkshopDatabaseSession,
  config: WorkshopRuntimeDatabaseConfig,
): boolean {
  return entry.config.environment === config.environment
    && entry.config.connectionString === config.connectionString;
}

function closeRetiredSession(entry: ReusableWorkshopDatabaseSession): Promise<void> {
  if (!entry.closePromise) {
    entry.removeFatalListener?.();
    entry.removeFatalListener = undefined;
    entry.closePromise = Promise.resolve().then(() => entry.session.close());
    void entry.closePromise.catch(() => undefined);
  }
  return entry.closePromise;
}

/**
 * Reuses one healthy session for each runtime database environment. A rotated
 * connection string never inherits the previous pool, and an in-flight request
 * keeps its retired pool alive until its lease is released.
 */
export function createReusableWorkshopDatabaseSessionFactory(
  openSession: WorkshopDatabaseSessionFactory,
): WorkshopDatabaseSessionFactory {
  const currentSessions = new Map<
    WorkshopRuntimeDatabaseConfig['environment'],
    ReusableWorkshopDatabaseSession
  >();

  function retire(entry: ReusableWorkshopDatabaseSession): void {
    if (entry.retired) {
      return;
    }
    entry.retired = true;
    if (currentSessions.get(entry.config.environment) === entry) {
      currentSessions.delete(entry.config.environment);
    }
    if (entry.activeLeases === 0) {
      void closeRetiredSession(entry);
    }
  }

  return function acquireSession(
    config: WorkshopRuntimeDatabaseConfig,
  ): WorkshopDatabaseSession {
    let entry = currentSessions.get(config.environment);
    if (!entry || entry.retired || !hasExactDatabaseConfig(entry, config)) {
      const previousEntry = entry;
      const session = openSession(config);
      const newEntry: ReusableWorkshopDatabaseSession = {
        activeLeases: 0,
        config,
        retired: false,
        session,
      };
      newEntry.removeFatalListener = session.onFatal?.(() => {
        retire(newEntry);
      });
      currentSessions.set(config.environment, newEntry);
      entry = newEntry;
      if (previousEntry) {
        retire(previousEntry);
      }
    }

    const acquiredEntry = entry;
    acquiredEntry.activeLeases += 1;
    let released = false;
    return Object.freeze({
      db: acquiredEntry.session.db,
      close: async () => {
        if (released) {
          return;
        }
        released = true;
        acquiredEntry.activeLeases -= 1;
        if (acquiredEntry.retired && acquiredEntry.activeLeases === 0) {
          await closeRetiredSession(acquiredEntry);
        }
      },
    });
  };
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

const acquireSharedNeonSession = createReusableWorkshopDatabaseSessionFactory(openNeonSession);

/** Acquires a shared Pool lease; callers must release it with `close()`. */
export function getWorkshopDb(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopDatabaseSession {
  return acquireSharedNeonSession(resolveWorkshopRuntimeDatabaseConfig(environment));
}

/** Preferred request-scoped API; always releases its shared Neon Pool lease. */
export const withWorkshopDb = createWorkshopDatabaseExecutor(acquireSharedNeonSession);
