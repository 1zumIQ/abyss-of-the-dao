import 'server-only';

import {
  parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema,
} from '@daoyuan/auth/session/config';
import { parseApplauseRuntimeConfigSchema } from '@daoyuan/catalog/applause/protocol';
import { sql } from 'drizzle-orm';

import {
  probeUpstashArtifactRedisReadiness,
  readArtifactRedisConfig,
} from '@/modules/registry/server/artifact-download-metrics';
import {
  createArtifactConsumerDpopVerifier,
  createArtifactDpopReplayPort,
  createUpstashArtifactDpopReplayStore,
  getWorkshopMaterializedRegistryRuntime,
  readDrizzlePrivateArtifactFact,
  type MaterializedRegistrySnapshot,
  type PrivateArtifactFactV1,
} from '@/modules/registry/server/artifact-download-runtime';
import {
  createWorkshopPrivateArtifactSigner,
} from '#workshop/provider/artifact-signer';
import {
  buildRegistryCurrentBlobPathname,
} from '@/platform/blob';
import {
  createWorkshopBlobPlatform,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import { withWorkshopDb } from '@/platform/database/server';
import {
  getWorkshopWorkflowDispatchService,
} from '@/platform/providers/workflow-dispatch-runtime';

import type { WorkshopMonitoringEnvironment } from './enablement';

type WorkshopDownloadReadinessConfiguration = Readonly<{
  redis: Readonly<{ url: string; token: string }>;
}>;

type RepresentativeDownloadRelease = Readonly<{
  packageId: string;
  version: string;
  artifact: Readonly<{
    sha256: string;
    byteLength: number;
    mediaType: string;
  }>;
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
    resolveWorkshopBlobProviderConfig(environment),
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
  const subject = parseApplauseRuntimeConfigSchema(environment).config;
  const blob = resolveWorkshopBlobProviderConfig(environment);
  const redis = readArtifactRedisConfig(environment);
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

  const dpopReplay = createArtifactDpopReplayPort({
    environment: session.environment,
    store: createUpstashArtifactDpopReplayStore(redis),
  });
  createArtifactConsumerDpopVerifier({
    environment,
    replay: dpopReplay,
  });
  createWorkshopPrivateArtifactSigner(environment);

  return Object.freeze({ redis });
}

function selectRepresentativeDownloadRelease(
  snapshot: MaterializedRegistrySnapshot,
): RepresentativeDownloadRelease | null {
  // Verified Index packages and releases already have canonical deterministic
  // ordering, so the first available pair is stable without another read model.
  for (const workshopPackage of snapshot.index.packages) {
    if (workshopPackage.availability !== 'available') continue;
    const release = workshopPackage.releases.find(
      ({ availability }) => availability === 'available',
    );
    if (!release) continue;
    return Object.freeze({
      packageId: workshopPackage.packageId,
      version: release.version,
      artifact: release.artifact,
    });
  }
  return null;
}

function privateArtifactFactMatchesRelease(
  fact: PrivateArtifactFactV1,
  release: RepresentativeDownloadRelease,
): boolean {
  return fact.environment === 'production'
    && fact.packageId === release.packageId
    && fact.version === release.version
    && fact.artifact.sha256 === release.artifact.sha256
    && fact.artifact.byteLength === release.artifact.byteLength
    && fact.artifact.mediaType === release.artifact.mediaType;
}

async function probeRepresentativePrivateArtifact(
  environment: WorkshopMonitoringEnvironment,
  snapshot: MaterializedRegistrySnapshot,
): Promise<void> {
  const release = selectRepresentativeDownloadRelease(snapshot);
  if (release === null) {
    await probeWorkshopDatabase(environment);
    return;
  }

  await withWorkshopDb(async (database) => {
    const fact = await database.transaction(
      (transaction) => readDrizzlePrivateArtifactFact(transaction, {
        packageId: release.packageId,
        version: release.version,
        environment: 'production',
      }),
    );
    if (fact === null || !privateArtifactFactMatchesRelease(fact, release)) {
      throw new Error('Workshop private artifact fact is unavailable');
    }
  }, environment);
}

export async function probeWorkshopAuthoringReadiness(
  environment: WorkshopMonitoringEnvironment = process.env,
): Promise<void> {
  await Promise.all([
    probeWorkshopDatabase(environment),
    probeWorkshopBlob(environment),
    getWorkshopWorkflowDispatchService().assertReady(),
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
        environment,
        verifiedSnapshot,
      ),
    ),
    probeUpstashArtifactRedisReadiness(configuration.redis),
  ]);
}
