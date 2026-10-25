import 'server-only';

import { sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';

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
export async function probeRepresentativePrivateArtifact(
  snapshot: MaterializedRegistrySnapshot,
  execute: WorkshopDatabaseExecutor,
): Promise<void> {
  const release = selectRepresentativeDownloadRelease(snapshot);
  if (release === null) {
    await execute(async (database) => {
      await database.execute(sql`select 1`);
    });
    return;
  }

  await execute(async (database) => {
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
  });
}
