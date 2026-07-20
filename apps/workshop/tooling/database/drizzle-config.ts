import { loadEnvConfig } from '@next/env';
import { defineConfig } from 'drizzle-kit';
import { z } from 'zod';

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

export function createMigrationConfig(
  variableName:
    | 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED'
    | 'STORAGE_PROD_DATABASE_URL_UNPOOLED',
) {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', console, true);
  const parsed = connectionUrlSchema.safeParse(process.env[variableName]);
  if (!parsed.success) {
    throw new Error(`Workshop migration configuration is invalid: ${variableName}`);
  }
  return defineConfig({
    ...baseConfig,
    dbCredentials: { url: parsed.data },
  });
}
