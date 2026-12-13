import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { promiseFunction } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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
    readStatementTimestamp: promiseFunction(readStatementTimestamp),
    readStatus: promiseFunction(readStatus),
    listOperations: promiseFunction(listOperations),
    claimAttempt: promiseFunction(claimAttempt),
    readRegistryHandoffFence: promiseFunction(readRegistryHandoffFence),
    assertCurrentAttempt: promiseFunction(assertCurrentAttempt),
    readPlanning: promiseFunction(readPlanning),
    readSealedBuild: promiseFunction(readSealedBuild),
    sealBuild: promiseFunction(sealBuild),
    reuseVerifiedSharedAssets: promiseFunction(reuseVerifiedSharedAssets),
    listUnverifiedAssetObjectIds: promiseFunction(listUnverifiedAssetObjectIds),
    listAssetTasks: promiseFunction(listAssetTasks),
    recordPublishedObject: promiseFunction(recordPublishedObject),
    readFinalization: promiseFunction(readFinalization),
    lockCurrentEligibility: promiseFunction(lockCurrentEligibility),
    lockFinalization: promiseFunction(lockFinalization),
    relockFinalization: promiseFunction(relockFinalization),
    finalizeReleasePostCas: promiseFunction(finalizeReleasePostCas),
    recordFailure: (
      transaction: WorkshopDatabaseTransaction,
      record: RecordPublicationFailureRecord,
    ) => runPromise(recordFailure(transaction, record, registryHandoff)),
  });
}
