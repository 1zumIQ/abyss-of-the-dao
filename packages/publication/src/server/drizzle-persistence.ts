import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';

import type { WorkshopPublicationPersistence } from './persistence';
import {
  claimAttempt,
  listOperations,
  readRegistryHandoffFence,
  readStatus,
  recordFailure,
  assertCurrentAttempt,
} from './drizzle-persistence/attempt-lifecycle';
import {
  readSealedBuild,
  sealBuild,
} from './drizzle-persistence/artifact-build';
import {
  listAssetTasks,
  listUnverifiedAssetObjectIds,
  readPlanning,
  recordPublishedObject,
  reuseVerifiedSharedAssets,
} from './drizzle-persistence/object-planning';
import {
  lockCurrentEligibility,
  lockFinalization,
  readFinalization,
} from './drizzle-persistence/finalization-read';
import { finalizeReleasePostCas } from './drizzle-persistence/release-finalization';
import { readStatementTimestamp } from './drizzle-persistence/shared';

export function createDrizzleWorkshopPublicationPersistence():
WorkshopPublicationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readStatementTimestamp,
    readStatus,
    listOperations,
    claimAttempt,
    readRegistryHandoffFence,
    assertCurrentAttempt,
    readPlanning,
    readSealedBuild,
    sealBuild,
    reuseVerifiedSharedAssets,
    listUnverifiedAssetObjectIds,
    listAssetTasks,
    recordPublishedObject,
    readFinalization,
    lockCurrentEligibility,
    lockFinalization,
    finalizeReleasePostCas,
    recordFailure,
  });
}
