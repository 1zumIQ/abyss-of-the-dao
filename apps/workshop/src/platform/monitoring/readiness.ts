import 'server-only';

import {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
} from '@daoyuan/auth/session/config';
import { parseConsumerSubjectRuntimeConfigSchema } from '@daoyuan/auth/consumer-subject/config';
import { sql } from 'drizzle-orm';

import { probeUpstashRedisReadiness } from '@daoyuan/redis/server';
import { readWorkshopRedisConfig } from '@/platform/providers/redis';
import { probeRepresentativePrivateArtifact } from '@daoyuan/registry/server/readiness/downloads';
import { getWorkshopMaterializedRegistryRuntime } from '@/platform/registry/materialized-runtime';
import {
  createWorkshopPrivateArtifactSigner,
} from '#workshop/provider/artifact-signer';
import {
  buildRegistryCurrentBlobPathname,
} from '@daoyuan/blob/workshop';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { withWorkshopDb } from '@/platform/database';

import type { WorkshopMonitoringEnvironment } from './enablement';

type WorkshopDownloadReadinessConfiguration = Readonly<{
  redis: ReturnType<typeof readWorkshopRedisConfig>;
}>;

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
  const platform = createWorkshopBlobPlatform(
    resolveWorkshopR2RuntimeConfig(environment),
  );
  const current = await platform.privateStore.head(
    buildRegistryCurrentBlobPathname(),
  );
  if (current === null) {
    throw new Error('Workshop Blob current pointer is unavailable');
  }
}

function resolveWorkshopDownloadReadinessConfiguration(
  environment: WorkshopMonitoringEnvironment,
): WorkshopDownloadReadinessConfiguration {
  const session = parseAuthSessionRuntimeConfigSchema(environment).config;
  const origin = parseAuthOriginRuntimeConfigSchema(environment).config;
  const subject = parseConsumerSubjectRuntimeConfigSchema(environment).config;
  const blob = resolveWorkshopR2RuntimeConfig(environment);
  const redis = readWorkshopRedisConfig(environment);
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

  createWorkshopPrivateArtifactSigner(environment);

  return Object.freeze({ redis });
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
  const configuration = resolveWorkshopDownloadReadinessConfiguration(
    environment,
  );
  const snapshotPromise = getWorkshopMaterializedRegistryRuntime().loadSnapshot();
  await Promise.all([
    snapshotPromise,
    snapshotPromise.then(
      (verifiedSnapshot) => probeRepresentativePrivateArtifact(
        verifiedSnapshot,
        (operation) => withWorkshopDb(operation, environment),
      ),
    ),
    probeUpstashRedisReadiness(configuration.redis),
  ]);
}
