import 'server-only';

import {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
} from '@daoyuan/auth/session/config';
import { parseApplauseRuntimeConfigSchema } from '@daoyuan/catalog/applause/protocol';
import { sql } from 'drizzle-orm';

import {
  createWorkshopMaterializedRegistryRuntime,
  probeUpstashArtifactRedisReadiness,
  readArtifactRedisConfig,
} from '@/modules/registry/server';
import {
  buildRegistryCurrentBlobPathname,
} from '@/platform/blob';
import {
  createVercelBlobPlatform,
  createVercelRegistryCurrentPointerStore,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';
import { withWorkshopDb } from '@/platform/database/server';

type WorkshopMonitoringEnvironment =
  Readonly<Record<string, string | undefined>>;

function fetchWorkshopRegistryForReadiness(input: string): Promise<Response> {
  return fetch(input, { cache: 'no-store' });
}

export function isWorkshopMonitoringEnabled(
  environment: WorkshopMonitoringEnvironment,
): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

async function probeWorkshopDatabase(
  environment: WorkshopMonitoringEnvironment,
): Promise<void> {
  await withWorkshopDb(async (database) => {
    await database.execute(sql`select 1`);
  }, environment);
}

async function probeWorkshopBlob(
  environment: WorkshopMonitoringEnvironment,
): Promise<void> {
  const platform = createVercelBlobPlatform(
    resolveWorkshopRuntimeBlobConfig(environment),
  );
  const current = await platform.privateStore.head(
    buildRegistryCurrentBlobPathname(),
  );
  if (current === null) {
    throw new Error('Workshop Blob current pointer is unavailable');
  }
}

function assertWorkshopDownloadConfiguration(
  environment: WorkshopMonitoringEnvironment,
): void {
  const session = parseAuthSessionRuntimeConfigSchema(environment).config;
  const origin = parseAuthOriginRuntimeConfigSchema(environment).config;
  const subject = parseApplauseRuntimeConfigSchema(environment).config;
  const blob = resolveWorkshopRuntimeBlobConfig(environment);
  if (
    !session
    || !origin
    || !subject
    || session.environment !== 'production'
    || subject.environment !== 'production'
    || blob.environment !== 'production'
  ) {
    throw new Error('Workshop download configuration is unavailable');
  }
}

export async function probeWorkshopRegistryReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  const blob = resolveWorkshopRuntimeBlobConfig(environment);
  const runtime = createWorkshopMaterializedRegistryRuntime({
    environment,
    currentPointerStore: createVercelRegistryCurrentPointerStore(blob),
    fetch: fetchWorkshopRegistryForReadiness,
  });
  await runtime.loadSnapshot();
}

export async function probeWorkshopAuthoringReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  await Promise.all([
    probeWorkshopDatabase(environment),
    probeWorkshopBlob(environment),
  ]);
}

export async function probeWorkshopDownloadsReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  assertWorkshopDownloadConfiguration(environment);
  await Promise.all([
    probeWorkshopRegistryReadiness(environment),
    probeWorkshopDatabase(environment),
    probeUpstashArtifactRedisReadiness(readArtifactRedisConfig(environment)),
  ]);
}
