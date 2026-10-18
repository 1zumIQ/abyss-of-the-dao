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

export function createMigrationConfig(variableName: WorkshopMigrationEnvironmentVariable) {
  const connection = loadWorkshopMigrationConnection(variableName);
  return defineConfig({
    ...baseConfig,
    dbCredentials: { url: connection.connectionString },
  });
}
