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

// Set once the runner returns, so a later connection cleanup failure keeps it.
let completedRun: WorkshopMigrationRunResult | undefined;

async function main(): Promise<void> {
  const target = parseTarget(process.argv[2]);
  const plan = readWorkshopMigrationPlan();
  const connection = loadWorkshopPostgresConfiguration(target);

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
  const result = await withPostgresPoolClient(pool, async (client: PoolClient) => {
    completedRun = await runWorkshopMigrations(adaptPoolClient(client), {
      expectedDatabaseName: connection.identity.database,
      ...(connection.candidate
        ? { migrationRole: connection.identity.role }
        : {}),
      plan,
    });
    return completedRun;
  });
  process.stdout.write(
    result.applied.length === 0
      ? `Workshop ${target} database is current.\n`
      : `Workshop ${target} database applied ${result.applied.length} migration(s).\n`,
  );
}

try {
  await main();
} catch (error) {
  process.stderr.write(formatWorkshopMigrationFailure(
    process.argv[2] === 'preview' || process.argv[2] === 'production' ? process.argv[2] : 'requested',
    error,
    completedRun,
  ));
  process.exitCode = 1;
}
