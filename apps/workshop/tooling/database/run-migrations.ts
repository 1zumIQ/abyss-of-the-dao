import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Pool, type PoolClient } from 'pg';

import {
  loadWorkshopPostgresConfiguration,
} from './drizzle-config';
import {
  readWorkshopMigrationPlan,
  WorkshopMigrationError,
} from '@daoyuan/database/tooling/workshop/migration-contract';
import { formatWorkshopMigrationFailure } from '@daoyuan/database/tooling/workshop/migration-failure-report';
import {
  runWorkshopMigrations,
  type WorkshopMigrationRunResult,
  type WorkshopMigrationSession,
} from '@daoyuan/database/tooling/workshop/safe-migration-runner';
import { withPostgresPoolClient } from '@daoyuan/database/tooling/workshop/postgres-pool-session';

type MigrationTarget = 'preview' | 'production';

function parseTarget(value: string | undefined): MigrationTarget {
  if (value === 'preview' || value === 'production') {
    return value;
  }
  throw new WorkshopMigrationError(
    'target-incompatible',
    'expected exactly one target: preview or production',
  );
}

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
export class WorkshopTargetMigrationFailure extends Error {
  // The formatted report replaces `cause`, which can quote SQL values or hosts; `options` never carries it.
  constructor(
    target: MigrationTarget | 'requested',
    cause: unknown,
    completedRun?: WorkshopMigrationRunResult,
    options?: ErrorOptions,
  ) {
    super(formatWorkshopMigrationFailure(target, cause, completedRun).trimEnd(), options);
    this.name = 'WorkshopTargetMigrationFailure';
  }
}

async function main(): Promise<void> {
  const target = parseTarget(process.argv[2]);
  const result = await runWorkshopTargetMigrations(target, loadWorkshopPostgresConfiguration(target));
  process.stdout.write(
    result.applied.length === 0
      ? `Workshop ${target} database is current.\n`
      : `Workshop ${target} database applied ${result.applied.length} migration(s).\n`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(error instanceof WorkshopTargetMigrationFailure
      ? `${error.message}\n`
      : formatWorkshopMigrationFailure('requested', error));
    process.exitCode = 1;
  }
}
