import { Pool, type PoolClient } from 'pg';

import {
  loadWorkshopPostgresConfiguration,
} from './drizzle-config';
import {
  readWorkshopMigrationPlan,
  WorkshopMigrationError,
} from './migration-contract';
import {
  runWorkshopMigrations,
  type WorkshopMigrationSession,
} from './safe-migration-runner';
import { withPostgresPoolClient } from './postgres-pool-session';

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
    return runWorkshopMigrations(adaptPoolClient(client), {
      expectedDatabaseName: connection.identity.database,
      ...(connection.candidate
        ? { migrationRole: connection.identity.role }
        : {}),
      plan,
    });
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
  const message = error instanceof WorkshopMigrationError
    || (error instanceof Error && /^(?:WORKSHOP_[A-Z_]+|POSTGRES_POOL_SESSION_CLEANUP_FAILED)(?:: (?:preview|production))?$/.test(error.message))
    ? error.message
    : 'migration-execution-failed: migration runner stopped before completion';
  process.stderr.write(`Workshop migration failed: ${message}\n`);
  process.exitCode = 1;
}
