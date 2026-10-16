import { createRequire } from 'node:module';

import type * as NextEnv from '@next/env';
import { defineConfig } from 'drizzle-kit';
import { z } from 'zod';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;

export type WorkshopMigrationEnvironmentVariable =
  | 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED'
  | 'STORAGE_PROD_DATABASE_URL_UNPOOLED';

const connectionUrlSchema = z.string().min(1).superRefine((value, context) => {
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
  if (url.hostname.includes('-pooler.')) {
    context.addIssue({ code: 'custom', message: 'Migrations require an unpooled connection URL' });
  }
  if (url.hash) {
    context.addIssue({ code: 'custom', message: 'Connection URL must not contain a fragment' });
  }
  const databasePath = url.pathname.slice(1);
  try {
    const databaseName = decodeURIComponent(databasePath);
    if (!databaseName || databaseName.includes('/') || databaseName.includes('\0')) {
      context.addIssue({ code: 'custom', message: 'Connection URL has an invalid database name' });
    }
  } catch {
    context.addIssue({ code: 'custom', message: 'Connection URL has an invalid database name' });
  }
});

const baseConfig = {
  dialect: 'postgresql' as const,
  schema: './src/platform/database/schema/index.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
  migrations: {
    table: '__workshop_migrations',
    schema: 'drizzle',
    prefix: 'timestamp' as const,
  },
};

export function createSchemaConfig() {
  return defineConfig(baseConfig);
}

export type WorkshopMigrationConnection = Readonly<{
  connectionString: string;
  databaseName: string;
}>;

export function resolveWorkshopMigrationConnection(
  variableName: WorkshopMigrationEnvironmentVariable,
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopMigrationConnection {
  const parsed = connectionUrlSchema.safeParse(environment[variableName]);
  if (!parsed.success) {
    throw new Error(`Workshop migration configuration is invalid: ${variableName}`);
  }
  const url = new URL(parsed.data);
  return Object.freeze({
    connectionString: parsed.data,
    databaseName: decodeURIComponent(url.pathname.slice(1)),
  });
}

export function loadWorkshopMigrationConnection(
  variableName: WorkshopMigrationEnvironmentVariable,
): WorkshopMigrationConnection {
  const { combinedEnv } = loadEnvConfig(
    process.cwd(),
    process.env.NODE_ENV !== 'production',
    { info: () => undefined, error: () => undefined },
    true,
  );
  return resolveWorkshopMigrationConnection(variableName, combinedEnv);
}

export type WorkshopDatabaseTarget = 'preview' | 'production';

const candidateIdentitySchema = z.object({
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65_535).default(5432),
  database: z.string().min(1).max(63),
  role: z.string().min(1).max(63),
});

export function resolveWorkshopPostgresConfiguration(
  target: WorkshopDatabaseTarget,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const prefix = target === 'production' ? 'STORAGE_PROD' : 'STORAGE_PREVIEW';
  const connection = resolveWorkshopMigrationConnection(
    `${prefix}_DATABASE_URL_UNPOOLED`, environment,
  );
  const url = new URL(connection.connectionString);
  const observed = {
    host: url.hostname, port: Number(url.port || 5432),
    database: connection.databaseName, role: decodeURIComponent(url.username),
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
      const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
      const mode = url.searchParams.get('sslmode');
      if (!(local && mode === 'disable')) {
        if (mode !== null && mode !== 'require' && mode !== 'verify-full') throw new Error('TLS required');
        url.searchParams.set('sslmode', 'verify-full');
      }
    } catch {
      throw new Error('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_INVALID');
    }
  } else if (!url.hostname.endsWith('.neon.tech')) {
    throw new Error('WORKSHOP_DATABASE_CANDIDATE_CONFIGURATION_REQUIRED');
  } else if (invalidOptions) {
    throw new Error('WORKSHOP_DATABASE_CONNECTION_OPTIONS_INVALID');
  }
  return {
    identity,
    candidate,
    connectionString: candidate ? url.toString() : connection.connectionString,
    providerProjectId: candidate ? null : environment[`${prefix}_NEON_PROJECT_ID`] || null,
  };
}

export function loadWorkshopPostgresConfiguration(target: WorkshopDatabaseTarget) {
  const { combinedEnv } = loadEnvConfig(
    process.cwd(), process.env.NODE_ENV !== 'production',
    { info: () => undefined, error: () => undefined }, true,
  );
  return resolveWorkshopPostgresConfiguration(target, combinedEnv);
}

export function createMigrationConfig(variableName: WorkshopMigrationEnvironmentVariable) {
  const connection = loadWorkshopMigrationConnection(variableName);
  return defineConfig({
    ...baseConfig,
    dbCredentials: { url: connection.connectionString },
  });
}
