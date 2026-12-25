import { Pool, type PoolClient } from 'pg';
import * as z from 'zod';

import type { Target } from '@daoyuan/cli/target';
import { withPostgresPoolClient } from '@daoyuan/database/tooling/workshop/postgres-pool-session';
import type { WorkshopMigrationSession } from '@daoyuan/database/tooling/workshop/safe-migration-runner';
import type { WorkshopPostgresConfiguration } from './drizzle-config';

export const providerProjectIdSchema = z.string().min(1).max(255).regex(/^[A-Za-z0-9_-]+$/u).nullable();

export type WorkshopDatabaseProbe = Readonly<{
  target: Target;
  expectedDatabaseName: string;
  providerProjectId?: string | null;
  requiredAccess?: 'read-only' | 'read-write';
  expectedRole?: string;
}>;

const timeouts = {
  preflight: { query_timeout: 30_000, statement_timeout: 30_000 },
  catalog: { query_timeout: 60_000, statement_timeout: 60_000 },
  migrate: { query_timeout: 330_000, statement_timeout: 300_000 },
};

export function withWorkshopAdminSession<Result>(
  operation: keyof typeof timeouts,
  target: Target,
  connection: WorkshopPostgresConfiguration,
  run: (session: WorkshopMigrationSession) => Promise<Result>,
) {
  const pool = new Pool({
    connectionString: connection.connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 5_000,
    ...timeouts[operation],
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: `daoyuan-workshop-${operation}-${target}`,
  });
  return withPostgresPoolClient(pool, (client: PoolClient) => run(Object.freeze({
    query: async (text, values) => {
      const result = await client.query(text, values === undefined ? undefined : [...values]);
      return Object.freeze({ rows: result.rows });
    },
  })));
}

/** Read one consistent snapshot and include only the pinned identity in the evidence. */
export function readWorkshopDatabaseEvidence<Evidence extends { data: object }>(
  operation: 'preflight' | 'catalog',
  target: Target,
  connection: WorkshopPostgresConfiguration,
  read: (session: WorkshopMigrationSession, input: WorkshopDatabaseProbe) => Promise<Evidence>,
) {
  return withWorkshopAdminSession(operation, target, connection, async (session) => {
    await session.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const result = await read(session, {
      target,
      expectedDatabaseName: connection.identity.database,
      expectedRole: connection.identity.role,
      providerProjectId: connection.providerProjectId,
      requiredAccess: 'read-only',
    });
    await session.query('COMMIT');
    return { ...result, data: { ...result.data, connectionTarget: connection.identity } };
  });
}
