import 'server-only';

import { createHash } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { z } from 'zod';

import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import * as schema from '@daoyuan/database/workshop/schema';
import {
  WorkshopDatabaseConfigurationError,
  type WorkshopDatabaseEnvironment,
  type WorkshopDatabaseSession,
  type WorkshopDatabaseSessionFactory,
} from '@daoyuan/database/workshop/contract';

/**
 * Node-hosted Workshop tooling (operator CLIs and profilers) cannot use the
 * Worker's Hyperdrive binding. Those commands opt into this leaf with
 * `--conditions=workshop-node`; Workers, Vite, Vitest, and TypeScript keep
 * resolving `#workshop/provider/database` to the Cloudflare leaf.
 */

const postgresUrlSchema = z.string().min(1).superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: 'custom', message: 'Expected a PostgreSQL connection URL' });
    return;
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    context.addIssue({ code: 'custom', message: 'Expected a PostgreSQL connection URL' });
  }
  if (!url.username || !url.password || !url.hostname || url.pathname === '/') {
    context.addIssue({ code: 'custom', message: 'Connection URL is missing required credentials' });
  }
  try {
    const database = decodeURIComponent(url.pathname.slice(1));
    if (database.includes('/') || database.includes('\0')) throw new Error('Invalid database');
  } catch {
    context.addIssue({ code: 'custom', message: 'Connection URL has an invalid database name' });
  }
  if (url.hash) {
    context.addIssue({ code: 'custom', message: 'Connection URL must not contain a fragment' });
  }
});

export type WorkshopNodeDatabaseConnectionConfig = Readonly<{
  environment: WorkshopDatabaseEnvironment;
  connectionString: string;
}>;

export function resolveWorkshopNodeDatabaseConnectionConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopNodeDatabaseConnectionConfig {
  let target: WorkshopDatabaseEnvironment;
  try {
    target = resolveWorkshopDeploymentEnvironment(environment);
  } catch (error) {
    throw new WorkshopDatabaseConfigurationError(
      'preview',
      'STORAGE_PREVIEW_DATABASE_URL',
      { cause: error },
    );
  }
  const variableName = target === 'production'
    ? 'STORAGE_PROD_DATABASE_URL'
    : 'STORAGE_PREVIEW_DATABASE_URL';
  const connectionString = postgresUrlSchema.safeParse(environment[variableName]);
  if (!connectionString.success
    || (target === 'preview' && !new URL(connectionString.data).hostname.includes('-pooler.'))) {
    throw new WorkshopDatabaseConfigurationError(target, variableName);
  }
  return Object.freeze({
    environment: target,
    connectionString: connectionString.data,
  });
}

/** Stable per-process connection budget for Node-hosted Workshop tooling. */
export const WORKSHOP_NODE_DATABASE_POOL_MAX_CONNECTIONS = 4;

/** In-memory catalog cache namespace; never log or persist connection credentials. */
export function resolveWorkshopDatabaseCacheNamespace(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const config = resolveWorkshopNodeDatabaseConnectionConfig(environment);
  return createHash('sha256').update(`${config.environment}:${config.connectionString}`).digest('hex');
}

type WorkshopPgPoolFactory = (config: PoolConfig) => Pool;
type WorkshopNodeDatabaseSessionFactory = (
  config: WorkshopNodeDatabaseConnectionConfig,
) => WorkshopDatabaseSession;

export function createNodeWorkshopDatabaseSessionFactory(
  createPool: WorkshopPgPoolFactory = (config) => new Pool(config),
): WorkshopNodeDatabaseSessionFactory {
  return function openNodeSession(config) {
    const pool = createPool({
      connectionString: config.connectionString,
      max: WORKSHOP_NODE_DATABASE_POOL_MAX_CONNECTIONS,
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
  readonly config: WorkshopNodeDatabaseConnectionConfig;
  readonly session: WorkshopDatabaseSession;
  removeFatalListener?: () => void;
  retired: boolean;
};

function hasExactDatabaseConfig(
  entry: ReusableWorkshopDatabaseSession,
  config: WorkshopNodeDatabaseConnectionConfig,
): boolean {
  return entry.config.environment === config.environment
    && entry.config.connectionString === config.connectionString;
}

function closeRetiredSession(entry: ReusableWorkshopDatabaseSession): Promise<void> {
  if (!entry.closePromise) {
    entry.removeFatalListener?.();
    entry.removeFatalListener = undefined;
    entry.closePromise = Promise.resolve().then(() => entry.session.close());
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Callers await the returned close promise and see its failure; this handler only marks it handled.
    void entry.closePromise.catch(() => undefined);
  }
  return entry.closePromise;
}

export function createReusableWorkshopDatabaseSessionFactory(
  openSession: WorkshopNodeDatabaseSessionFactory,
): WorkshopNodeDatabaseSessionFactory {
  const currentSessions = new Map<
    WorkshopNodeDatabaseConnectionConfig['environment'],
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
  createNodeWorkshopDatabaseSessionFactory(),
);

export const openWorkshopDatabaseSession: WorkshopDatabaseSessionFactory = (
  environment = process.env,
) => acquireSharedSession(resolveWorkshopNodeDatabaseConnectionConfig(environment));
