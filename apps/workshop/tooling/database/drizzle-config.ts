import { createRequire } from 'node:module';

import type * as NextEnv from '@next/env';
import { defineConfig } from 'drizzle-kit';
import * as z from 'zod';

import type { Target } from '@daoyuan/cli/target';
import { workshopDrizzleSchemaConfig } from '@daoyuan/database/tooling/workshop/drizzle-schema-config';
import { isLoopbackHostname } from '@daoyuan/schema/origin';

import { postgresDatabaseName, readPostgresUrl } from './postgres-url';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;

export type WorkshopMigrationEnvironmentVariable =
  | 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED'
  | 'STORAGE_PROD_DATABASE_URL_UNPOOLED';

function migrationConnection(
  variableName: WorkshopMigrationEnvironmentVariable,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const connection = readPostgresUrl(environment[variableName]);
  const databaseName = connection && postgresDatabaseName(connection.url);
  if (!connection || connection.pooled || !databaseName) {
    throw new Error(`Workshop migration configuration is invalid: ${variableName}`);
  }
  return { ...connection, databaseName };
}

export function resolveWorkshopMigrationConnection(
  variableName: WorkshopMigrationEnvironmentVariable,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const { connectionString, databaseName } = migrationConnection(variableName, environment);
  return Object.freeze({ connectionString, databaseName });
}

const candidateIdentitySchema = z.object({
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65_535).default(5432),
  database: z.string().min(1).max(63),
  role: z.string().min(1).max(63),
});

export function resolveWorkshopPostgresConfiguration(
  target: Target,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const prefix = target === 'production' ? 'STORAGE_PROD' : 'STORAGE_PREVIEW';
  const { connectionString, databaseName, url } = migrationConnection(`${prefix}_DATABASE_URL_UNPOOLED`, environment);
  const observed = {
    host: url.hostname, port: Number(url.port || 5432),
    database: databaseName, role: decodeURIComponent(url.username),
  };
  const candidate = target === 'production' && environment.STORAGE_PROD_DATABASE_TARGET !== undefined;
  const invalidOptions = [...url.searchParams.keys()].some(key => (
    !['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'channel_binding'].includes(key)
    || url.searchParams.getAll(key).length !== 1
  ));
  let identity = observed;
  if (candidate) {
    try {
      identity = candidateIdentitySchema.parse(JSON.parse(environment.STORAGE_PROD_DATABASE_TARGET!) as unknown);
      if (Object.entries(identity).some(([key, value]) => observed[key as keyof typeof observed] !== value)
        || url.hostname.endsWith('.pooler.supabase.com')) throw new Error('Unexpected target');
      // The operator pins a direct candidate endpoint. Do not allow URL options
      // to override its host, role, or TLS certificate verification.
      if (invalidOptions || url.searchParams.has('channel_binding')) throw new Error('Unexpected option');
      const local = isLoopbackHostname(url.hostname);
      const mode = url.searchParams.get('sslmode');
      if (!(local && mode === 'disable')) {
        if (mode !== null && mode !== 'require' && mode !== 'verify-full') throw new Error('TLS required');
        url.searchParams.set('sslmode', 'verify-full');
      }
    } catch (error) {
      throw new Error('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_INVALID', { cause: error });
    }
  } else if (!url.hostname.endsWith('.neon.tech')) {
    throw new Error('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_REQUIRED');
  } else if (invalidOptions) {
    throw new Error('WORKSHOP_DATABASE_CONNECTION_OPTIONS_INVALID');
  }
  return {
    identity,
    candidate,
    connectionString: candidate ? url.toString() : connectionString,
    providerProjectId: candidate ? null : environment[`${prefix}_NEON_PROJECT_ID`] || null,
  };
}

export type WorkshopPostgresConfiguration = ReturnType<typeof resolveWorkshopPostgresConfiguration>;

export function createMigrationConfig(variableName: WorkshopMigrationEnvironmentVariable) {
  const { combinedEnv } = loadEnvConfig(
    process.cwd(), process.env.NODE_ENV !== 'production',
    { info: () => undefined, error: () => undefined }, true,
  );
  const connection = resolveWorkshopMigrationConnection(variableName, combinedEnv);
  return defineConfig({
    ...workshopDrizzleSchemaConfig,
    dbCredentials: { url: connection.connectionString },
  });
}
