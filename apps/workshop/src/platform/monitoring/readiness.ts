import 'server-only';

import * as Effect from 'effect/Effect';

import { onDatabase, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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

type WorkshopMonitoringEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopDownloadReadinessConfiguration = Readonly<{
  redis: ReturnType<typeof readWorkshopRedisConfig>;
}>;

const probeWorkshopDatabase = Effect.fn('workshop.readiness.database')(function* (
  environment: WorkshopMonitoringEnvironment,
) {
  yield* onDatabase(withWorkshopDb, (database) => Effect.asVoid(
    portStep(() => database.execute(sql`select 1`)),
  ), environment);
});

const probeWorkshopBlob = Effect.fn('workshop.readiness.blob')(function* (
  environment: WorkshopMonitoringEnvironment,
) {
  const platform = createWorkshopBlobPlatform(
    resolveWorkshopR2RuntimeConfig(environment),
  );
  const current = yield* portStep(() => platform.privateStore.head(
    buildRegistryCurrentBlobPathname(),
  ));
  if (current === null) {
    return yield* Effect.fail(new Error('Workshop Blob current pointer is unavailable'));
  }
});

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

export function probeWorkshopAuthoringReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  return runPromise(Effect.all([
    probeWorkshopDatabase(environment),
    probeWorkshopBlob(environment),
  ], { concurrency: 'unbounded', discard: true }));
}

export function probeWorkshopDownloadsReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const configuration = resolveWorkshopDownloadReadinessConfiguration(
      environment,
    );
    const representativeArtifact = portStep(() => getWorkshopMaterializedRegistryRuntime().loadSnapshot()).pipe(
      Effect.andThen((verifiedSnapshot) => portStep(() => probeRepresentativePrivateArtifact(
        verifiedSnapshot,
        (operation) => withWorkshopDb(operation, environment),
      ))),
    );
    yield* Effect.all([
      representativeArtifact,
      portStep(() => probeUpstashRedisReadiness(configuration.redis)),
    ], { concurrency: 'unbounded', discard: true });
  }));
}
