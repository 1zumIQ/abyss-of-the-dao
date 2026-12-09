import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'dotenv';
import { Pool, type PoolClient } from 'pg';

import { resolveWorkshopPostgresConfiguration } from '../database/drizzle-config';
import { assertWorkshopMigrationTargetSafe, workshopTargetIdentitySchema, workshopTargetIdentitySql } from '@daoyuan/database/tooling/workshop/migration-plumbing';
import { withPostgresPoolClient } from '@daoyuan/database/tooling/workshop/postgres-pool-session';

export type WorkshopEnvironmentCommand = Readonly<{
  target: 'preview' | 'production';
  command: readonly [string, ...string[]];
}>;

const workshopRoot = fileURLToPath(new URL('../..', import.meta.url));
const administratorCommands = new Set(['db:bootstrap-admin', 'db:grant-admin', 'db:grant-moderator']);
const parentEnvironmentNames = new Set([
  'ALL_PROXY', 'COLORTERM', 'COREPACK_HOME', 'FORCE_COLOR', 'HOME',
  'HTTP_PROXY', 'HTTPS_PROXY', 'LANG', 'LC_ALL', 'LC_CTYPE', 'LOGNAME',
  'NODE_EXTRA_CA_CERTS', 'NO_COLOR', 'NO_PROXY', 'PATH', 'PNPM_HOME',
  'SHELL', 'SSL_CERT_DIR', 'SSL_CERT_FILE', 'TERM', 'TMPDIR', 'USER',
  'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME',
  'all_proxy', 'http_proxy', 'https_proxy', 'no_proxy',
]);

function assertDatabaseCommand(command: WorkshopEnvironmentCommand): void {
  const [script, ...args] = command.command;
  const environmentArgument = args.indexOf('--environment');
  if (environmentArgument >= 0 && args[environmentArgument + 1] !== command.target) {
    throw new Error('WORKSHOP_COMMAND_TARGET_MISMATCH');
  }
  if (!administratorCommands.has(script) && ![
    `db:preflight:${command.target}`, `db:verify-remote:${command.target}`,
    `db:migrate:${command.target}`, `wiki:publication:${command.target}`, `db:wiki-history:${command.target}`,
  ].includes(script)) {
    throw new Error('WORKSHOP_DATABASE_COMMAND_UNSUPPORTED');
  }
}

export function createWorkshopCommandEnvironment(
  command: WorkshopEnvironmentCommand,
  input: Readonly<Record<string, string | undefined>>,
  parent: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  assertDatabaseCommand(command);
  if (command.target === 'preview' && input.STORAGE_PROD_DATABASE_TARGET !== undefined) {
    throw new Error('WORKSHOP_COMMAND_TARGET_MISMATCH');
  }
  const { candidate, identity, connectionString, providerProjectId } = resolveWorkshopPostgresConfiguration(command.target, input);
  const prefix = command.target === 'production' ? 'STORAGE_PROD' : 'STORAGE_PREVIEW';
  const runtimeUrl = new URL(connectionString);
  if (command.target === 'preview') {
    runtimeUrl.hostname = identity.host.replace('.', '-pooler.');
  }

  const environment = Object.fromEntries(Object.entries(parent)
    .filter(([name]) => parentEnvironmentNames.has(name))) as NodeJS.ProcessEnv;
  return Object.assign(environment, {
    NODE_ENV: 'production',
    DAOYUAN_ENVIRONMENT: command.target,
    ...(candidate ? { STORAGE_PROD_DATABASE_TARGET: JSON.stringify(identity) } : {}),
    ...(providerProjectId === null ? {} : { [`${prefix}_NEON_PROJECT_ID`]: providerProjectId }),
    [`${prefix}_DATABASE_URL_UNPOOLED`]: connectionString,
    // Preview Node administration retains its pooled Neon connection.
    [`${prefix}_DATABASE_URL`]: runtimeUrl.toString(),
  });
}

export function readWorkshopCommandEnvironment(
  command: WorkshopEnvironmentCommand,
  source: Readonly<Record<string, string | undefined>>,
  projectRoot = workshopRoot,
): NodeJS.ProcessEnv {
  const envPath = source.DAOYUAN_WORKSHOP_DATABASE_ENV_FILE
    ?? resolve(projectRoot, `.env.database.${command.target}`);
  let input: Record<string, string>;
  try {
    input = parse(readFileSync(envPath));
  } catch (error) {
    throw new Error('WORKSHOP_DATABASE_ENV_FILE_UNREADABLE', { cause: error });
  }
  return createWorkshopCommandEnvironment(command, input, source);
}

/** Administrator commands write; confirm the connection reaches the expected read-write target first. */
export async function assertWorkshopAdministratorTarget(
  target: WorkshopEnvironmentCommand['target'],
  environment: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  const connection = resolveWorkshopPostgresConfiguration(target, environment);
  await withPostgresPoolClient(new Pool({
    connectionString: connection.connectionString, max: 1,
    connectionTimeoutMillis: 15_000, query_timeout: 15_000,
    application_name: `daoyuan-workshop-admin-preflight-${target}`,
  }), async (client: PoolClient) => {
    const result = await client.query(workshopTargetIdentitySql);
    const identity = workshopTargetIdentitySchema.parse(result.rows[0]);
    assertWorkshopMigrationTargetSafe(identity, connection.identity.database, 'read-write', connection.identity.role);
  });
}
