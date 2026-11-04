import { Pool, type PoolClient } from 'pg';

import type { loadWorkshopPostgresConfiguration } from './drizzle-config';
import { readWorkshopMigrationPlan, type WorkshopMigrationPlan } from '@daoyuan/database/tooling/workshop/migration-contract';
import { formatWorkshopMigrationFailure } from '@daoyuan/database/tooling/workshop/migration-failure-report';
import {
  runWorkshopMigrations,
  type WorkshopMigrationRunResult,
  type WorkshopMigrationSession,
} from '@daoyuan/database/tooling/workshop/safe-migration-runner';
import { withPostgresPoolClient } from '@daoyuan/database/tooling/workshop/postgres-pool-session';

type MigrationTarget = 'preview' | 'production';

/** The repository's forward migration plan, for operations that report pending migrations. */
export { readWorkshopMigrationPlan, type WorkshopMigrationPlan };

function adaptPoolClient(client: PoolClient): WorkshopMigrationSession {
  return Object.freeze({
    query: async (text, values) => {
      const result = await client.query(text, values === undefined ? undefined : [...values]);
      return { rows: result.rows as readonly unknown[] };
    },
  });
}

type WorkshopMigrationConnection = ReturnType<typeof loadWorkshopPostgresConfiguration>;

/**
 * Applies pending forward migrations under the runner's advisory lock. A
 * failure after the runner returned still carries its result, so a cleanup
 * failure report keeps what was applied.
 */
export async function runWorkshopTargetMigrations(
  target: MigrationTarget,
  connection: WorkshopMigrationConnection,
  plan = readWorkshopMigrationPlan(),
): Promise<WorkshopMigrationRunResult> {
  let completedRun: WorkshopMigrationRunResult | undefined;
  const pool = new Pool({
    connectionString: connection.connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 5_000,
    query_timeout: 330_000,
    statement_timeout: 300_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: `daoyuan-workshop-migrate-${target}`,
  });
  try {
    return await withPostgresPoolClient(pool, async (client: PoolClient) => {
      completedRun = await runWorkshopMigrations(adaptPoolClient(client), {
        expectedDatabaseName: connection.identity.database,
        ...(connection.candidate
          ? { migrationRole: connection.identity.role }
          : {}),
        plan,
      });
      return completedRun;
    });
  } catch (error) {
    throw new WorkshopTargetMigrationFailure(target, error, completedRun);
  }
}

/** A migration failure whose message never quotes driver messages, SQL values or hosts. */
class WorkshopTargetMigrationFailure extends Error {
  // The formatted report replaces `cause`, which can quote SQL values or hosts; `options` never carries it.
  constructor(
    target: MigrationTarget,
    cause: unknown,
    completedRun?: WorkshopMigrationRunResult,
    options?: ErrorOptions,
  ) {
    super(formatWorkshopMigrationFailure(target, cause, completedRun).trimEnd(), options);
    this.name = 'WorkshopTargetMigrationFailure';
  }
}
