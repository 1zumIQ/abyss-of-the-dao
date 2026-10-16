import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'dotenv';
import { Pool, type PoolClient } from 'pg';

import { resolveWorkshopPostgresConfiguration } from '../database/drizzle-config';
import { assertWorkshopMigrationTargetSafe, workshopTargetIdentitySchema, workshopTargetIdentitySql } from '../database/migration-plumbing';
import { withPostgresPoolClient } from '../database/postgres-pool-session';
import {
  createIsolatedVercelCliEnvironment,
  parseWorkshopVercelEnvironmentCommand,
  runWorkshopVercelEnvironmentCommand,
  type WorkshopVercelEnvironmentCommand,
} from './run-vercel-workshop-command';

const workshopRoot = fileURLToPath(new URL('../..', import.meta.url));

export function createWorkshopCommandEnvironment(
  command: WorkshopVercelEnvironmentCommand,
  input: Readonly<Record<string, string | undefined>>,
  parent: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  const [script, ...args] = command.command;
  const environmentArgument = args.indexOf('--environment');
  if (
    command.target !== 'production'
    || (environmentArgument >= 0 && args[environmentArgument + 1] !== command.target)
  ) throw new Error('WORKSHOP_COMMAND_TARGET_MISMATCH');

  if (![
    'db:preflight:production', 'db:verify-remote:production', 'db:migrate:production',
    'db:bootstrap-admin', 'db:grant-admin', 'db:grant-moderator',
  ].includes(script)) throw new Error('WORKSHOP_DATABASE_COMMAND_UNSUPPORTED');

  if (input.STORAGE_PROD_DATABASE_TARGET === undefined) {
    throw new Error('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_REQUIRED');
  }
  const { identity, connectionString } = resolveWorkshopPostgresConfiguration('production', input);

  return Object.assign(createIsolatedVercelCliEnvironment(parent), {
    NODE_ENV: 'production',
    DAOYUAN_ENVIRONMENT: command.target,
    VERCEL_ENV: command.target,
    STORAGE_PROD_DATABASE_TARGET: JSON.stringify(identity),
    STORAGE_PROD_DATABASE_URL_UNPOOLED: connectionString,
    // Administration uses the same verified direct target as migration tools.
    STORAGE_PROD_DATABASE_URL: connectionString,
  });
}

export function readWorkshopCommandEnvironment(
  command: WorkshopVercelEnvironmentCommand,
  source: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv | null {
  const envPath = source.DAOYUAN_WORKSHOP_DATABASE_ENV_FILE;
  if (envPath === undefined) return null;
  return createWorkshopCommandEnvironment(command, parse(readFileSync(envPath)), source);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const command = parseWorkshopVercelEnvironmentCommand(process.argv.slice(2));
    const environment = readWorkshopCommandEnvironment(command, process.env);
    if (environment === null) {
      // Preserve current production operations until a candidate is selected.
      process.exitCode = runWorkshopVercelEnvironmentCommand(command);
    } else {
      if (['db:bootstrap-admin', 'db:grant-admin', 'db:grant-moderator'].includes(command.command[0])) {
        const connection = resolveWorkshopPostgresConfiguration('production', environment);
        await withPostgresPoolClient(new Pool({
          connectionString: connection.connectionString, max: 1,
          connectionTimeoutMillis: 15_000, query_timeout: 15_000,
          application_name: 'daoyuan-workshop-admin-preflight-production',
        }), async (client: PoolClient) => {
          const result = await client.query(workshopTargetIdentitySql);
          const identity = workshopTargetIdentitySchema.parse(result.rows[0]);
          assertWorkshopMigrationTargetSafe(identity, connection.identity.database, 'read-write', connection.identity.role);
        });
      }
      const result = spawnSync('pnpm', ['--dir', workshopRoot, ...command.command], {
        cwd: workshopRoot, env: environment, stdio: 'inherit',
      });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    }
  } catch (error) {
    const code = error instanceof Error && /^WORKSHOP_[A-Z_]+$/.test(error.message)
      ? error.message : 'WORKSHOP_DATABASE_COMMAND_FAILED';
    process.stderr.write(`${code}\n`);
    process.exitCode = 1;
  }
}
