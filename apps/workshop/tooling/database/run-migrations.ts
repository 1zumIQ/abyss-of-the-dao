import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import WebSocket from 'ws';

import {
  loadWorkshopMigrationConnection,
  type WorkshopMigrationEnvironmentVariable,
} from './drizzle-config';
import {
  readWorkshopMigrationPlan,
  WorkshopMigrationError,
} from './migration-contract';
import {
  runWorkshopMigrations,
  type WorkshopMigrationSession,
} from './safe-migration-runner';

type MigrationTarget = 'preview' | 'production';

const targetEnvironmentVariables: Readonly<
  Record<MigrationTarget, WorkshopMigrationEnvironmentVariable>
> = Object.freeze({
  preview: 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED',
  production: 'STORAGE_PROD_DATABASE_URL_UNPOOLED',
});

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
  const connection = loadWorkshopMigrationConnection(targetEnvironmentVariables[target]);

  neonConfig.webSocketConstructor = WebSocket;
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
  let client: PoolClient | undefined;
  let failed = false;
  try {
    client = await pool.connect();
    const result = await runWorkshopMigrations(adaptPoolClient(client), {
      expectedDatabaseName: connection.databaseName,
      plan,
    });
    process.stdout.write(
      result.applied.length === 0
        ? `Workshop ${target} database is current.\n`
        : `Workshop ${target} database applied ${result.applied.length} migration(s).\n`,
    );
  } catch (error) {
    failed = true;
    const safeError = error instanceof WorkshopMigrationError
      ? error
      : new WorkshopMigrationError(
        'migration-execution-failed',
        'migration runner stopped before completion',
      );
    process.stderr.write(`Workshop ${target} migration failed: ${safeError.message}\n`);
    process.exitCode = 1;
  } finally {
    client?.release(failed);
    await pool.end();
  }
}

try {
  await main();
} catch {
  process.stderr.write(
    'Workshop migration failed: migration-execution-failed: cleanup did not complete.\n',
  );
  process.exitCode = 1;
}
