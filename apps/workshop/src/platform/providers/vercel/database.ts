import 'server-only';

import { createHash } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';

import * as schema from '@/platform/database/schema';
import type {
  WorkshopDatabaseSession,
  WorkshopDatabaseSessionFactory,
} from '@/platform/database/contract';
import {
  resolveVercelWorkshopDatabaseConnectionConfig,
  type VercelWorkshopDatabaseConnectionConfig,
} from './database-config';

/** Stable per-deployment connection budget for the Vercel Node runtime. */
export const WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS = 4;

/** In-memory catalog cache namespace; never log or persist connection credentials. */
export function resolveWorkshopDatabaseCacheNamespace(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const config = resolveVercelWorkshopDatabaseConnectionConfig(environment);
  return createHash('sha256').update(`${config.environment}:${config.connectionString}`).digest('hex');
}

type WorkshopPgPoolFactory = (config: PoolConfig) => Pool;
type VercelWorkshopDatabaseSessionFactory = (
  config: VercelWorkshopDatabaseConnectionConfig,
) => WorkshopDatabaseSession;

export function createVercelWorkshopDatabaseSessionFactory(
  createPool: WorkshopPgPoolFactory = (config) => new Pool(config),
): VercelWorkshopDatabaseSessionFactory {
  return function openVercelSession(config) {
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

type ReusableWorkshopDatabaseSession = {
  activeLeases: number;
  closePromise?: Promise<void>;
  readonly config: VercelWorkshopDatabaseConnectionConfig;
  readonly session: WorkshopDatabaseSession;
  removeFatalListener?: () => void;
  retired: boolean;
};

function hasExactDatabaseConfig(
  entry: ReusableWorkshopDatabaseSession,
  config: VercelWorkshopDatabaseConnectionConfig,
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

export function createReusableWorkshopDatabaseSessionFactory(
  openSession: VercelWorkshopDatabaseSessionFactory,
): VercelWorkshopDatabaseSessionFactory {
  const currentSessions = new Map<
    VercelWorkshopDatabaseConnectionConfig['environment'],
    ReusableWorkshopDatabaseSession
  >();

  function retire(entry: ReusableWorkshopDatabaseSession): void {
    if (entry.retired) return;
    entry.retired = true;
    if (currentSessions.get(entry.config.environment) === entry) {
      currentSessions.delete(entry.config.environment);
    }
    if (entry.activeLeases === 0) void closeRetiredSession(entry);
  }

  return function acquireSession(config) {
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
      newEntry.removeFatalListener = session.onFatal?.(() => retire(newEntry));
      currentSessions.set(config.environment, newEntry);
      entry = newEntry;
      if (previousEntry) retire(previousEntry);
    }

    const acquiredEntry = entry;
    acquiredEntry.activeLeases += 1;
    let released = false;
    return Object.freeze({
      db: acquiredEntry.session.db,
      close: async () => {
        if (released) return;
        released = true;
        acquiredEntry.activeLeases -= 1;
        if (acquiredEntry.retired && acquiredEntry.activeLeases === 0) {
          await closeRetiredSession(acquiredEntry);
        }
      },
    });
  };
}

const acquireSharedSession = createReusableWorkshopDatabaseSessionFactory(
  createVercelWorkshopDatabaseSessionFactory(),
);

export const openWorkshopDatabaseSession: WorkshopDatabaseSessionFactory = (
  environment = process.env,
) => acquireSharedSession(resolveVercelWorkshopDatabaseConnectionConfig(environment));
