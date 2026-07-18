import 'server-only';

import { z } from 'zod';

const vercelEnvironmentSchema = z.enum(['production', 'preview', 'development']).optional();

const pooledPostgresUrlSchema = z.string().min(1).superRefine((value, context) => {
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
  if (!url.hostname.includes('-pooler.')) {
    context.addIssue({ code: 'custom', message: 'Runtime requires a pooled Neon connection URL' });
  }
  if (url.hash) {
    context.addIssue({ code: 'custom', message: 'Connection URL must not contain a fragment' });
  }
});

export type WorkshopDatabaseEnvironment = 'preview' | 'production';

export type WorkshopRuntimeDatabaseConfig = Readonly<{
  environment: WorkshopDatabaseEnvironment;
  connectionString: string;
}>;

export class WorkshopDatabaseConfigurationError extends Error {
  readonly code = 'WORKSHOP_DATABASE_CONFIGURATION_INVALID';

  constructor(
    readonly environment: WorkshopDatabaseEnvironment,
    readonly variableName: 'STORAGE_PREVIEW_DATABASE_URL' | 'STORAGE_PROD_DATABASE_URL',
  ) {
    super(`Workshop ${environment} database configuration is invalid`);
    this.name = 'WorkshopDatabaseConfigurationError';
  }
}

export function resolveWorkshopRuntimeDatabaseConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeDatabaseConfig {
  const vercelEnvironment = vercelEnvironmentSchema.safeParse(environment.VERCEL_ENV);
  const target: WorkshopDatabaseEnvironment = vercelEnvironment.success
    && vercelEnvironment.data === 'production'
    ? 'production'
    : 'preview';
  const variableName = target === 'production'
    ? 'STORAGE_PROD_DATABASE_URL'
    : 'STORAGE_PREVIEW_DATABASE_URL';

  if (!vercelEnvironment.success) {
    throw new WorkshopDatabaseConfigurationError(target, variableName);
  }
  const connectionString = pooledPostgresUrlSchema.safeParse(environment[variableName]);
  if (!connectionString.success) {
    throw new WorkshopDatabaseConfigurationError(target, variableName);
  }
  return Object.freeze({
    environment: target,
    connectionString: connectionString.data,
  });
}
