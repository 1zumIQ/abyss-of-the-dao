import 'server-only';

import { sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { onDatabase, portStep } from '@daoyuan/effect-kit/ports';

import type { MaterializedRegistrySnapshot } from '../materialized/registry-reader';
import {
  readDrizzlePrivateArtifactFact,
  type PrivateArtifactFactV1,
} from '../private-artifact-fact';

type RepresentativeDownloadRelease = Readonly<{
  packageId: string;
  version: string;
  artifact: Readonly<{
    sha256: string;
    byteLength: number;
    mediaType: string;
  }>;
}>;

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

/**
 * Proves that the first available release in the serving Registry has the
 * matching Production private artifact fact. An empty catalog still proves
 * database reachability with a minimal query.
 */
const representativePrivateArtifactProbe = Effect.fn('registry.readiness.probe-private-artifact')(function* (
  snapshot: MaterializedRegistrySnapshot,
  execute: WorkshopDatabaseExecutor,
): Effect.fn.Return<void, unknown> {
  const release = selectRepresentativeDownloadRelease(snapshot);
  if (release === null) {
    yield* onDatabase(execute, (database) => portStep(() => database.execute(sql`select 1`)));
    return;
  }

  const fact = yield* onDatabase(execute, (database) => portStep(() => database.transaction(
    (transaction) => readDrizzlePrivateArtifactFact(transaction, {
      packageId: release.packageId,
      version: release.version,
      environment: 'production',
    }),
  )));
  if (fact === null || !privateArtifactFactMatchesRelease(fact, release)) {
    return yield* Effect.fail(new Error('Workshop private artifact fact is unavailable'));
  }
});

export function probeRepresentativePrivateArtifact(
  snapshot: MaterializedRegistrySnapshot,
  execute: WorkshopDatabaseExecutor,
): Promise<void> {
  return runServerEffect(representativePrivateArtifactProbe(snapshot, execute));
}
