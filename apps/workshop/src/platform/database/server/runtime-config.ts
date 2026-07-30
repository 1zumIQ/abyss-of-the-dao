import 'server-only';

import { z } from 'zod';

import {
  resolveWorkshopDeploymentEnvironment,
} from '#workshop/provider/runtime-environment';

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
  let target: WorkshopDatabaseEnvironment;
  try {
    target = resolveWorkshopDeploymentEnvironment(environment);
  } catch {
    throw new WorkshopDatabaseConfigurationError(
      'preview',
      'STORAGE_PREVIEW_DATABASE_URL',
    );
  }
  const variableName = target === 'production'
    ? 'STORAGE_PROD_DATABASE_URL'
    : 'STORAGE_PREVIEW_DATABASE_URL';

  const connectionString = pooledPostgresUrlSchema.safeParse(environment[variableName]);
  if (!connectionString.success) {
    throw new WorkshopDatabaseConfigurationError(target, variableName);
  }
  return Object.freeze({
    environment: target,
    connectionString: connectionString.data,
  });
}
