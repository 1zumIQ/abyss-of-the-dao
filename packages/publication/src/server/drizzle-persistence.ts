import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import type {
  RecordPublicationFailureRecord,
  WorkshopPublicationPersistence,
} from './persistence';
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
  relockFinalization,
} from './drizzle-persistence/finalization-read';
import { finalizeReleasePostCas } from './drizzle-persistence/release-finalization';
import { readStatementTimestamp } from './drizzle-persistence/shared';
import type { PublicationRegistryHandoff } from './registry-handoff';

export function createDrizzleWorkshopPublicationPersistence(
  registryHandoff: PublicationRegistryHandoff,
): WorkshopPublicationPersistence<WorkshopDatabaseTransaction> {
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
    relockFinalization,
    finalizeReleasePostCas,
    recordFailure: (
      transaction: WorkshopDatabaseTransaction,
      record: RecordPublicationFailureRecord,
    ) => recordFailure(transaction, record, registryHandoff),
  });
}
