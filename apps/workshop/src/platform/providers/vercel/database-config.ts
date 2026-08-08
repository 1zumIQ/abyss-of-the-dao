import 'server-only';

import { z } from 'zod';

import {
  resolveWorkshopDeploymentEnvironment,
} from './runtime-environment';
import {
  WorkshopDatabaseConfigurationError,
  type WorkshopDatabaseEnvironment,
  type WorkshopRuntimeDatabaseConfig,
} from '@/platform/database/contract';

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

export type VercelWorkshopDatabaseConnectionConfig = Readonly<{
  environment: WorkshopDatabaseEnvironment;
  connectionString: string;
}>;

export function resolveVercelWorkshopDatabaseConnectionConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): VercelWorkshopDatabaseConnectionConfig {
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

export function resolveWorkshopProviderDatabaseConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeDatabaseConfig {
  const { environment: target } = resolveVercelWorkshopDatabaseConnectionConfig(
    environment,
  );
  return Object.freeze({ environment: target });
}
