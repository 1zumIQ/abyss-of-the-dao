import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';

import type { WorkshopPublicationPersistence } from './persistence';
import {
  claimAttempt,
  listOperations,
  readStatus,
  recordFailure,
  registerManualRetry,
  renewLease,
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
} from './drizzle-persistence/object-planning';
import {
  lockCurrentEligibility,
  lockFinalization,
  readFinalization,
} from './drizzle-persistence/finalization-read';
import {
  completeFinalization,
  finalizeReleasePostCas,
  materializeRelease,
} from './drizzle-persistence/release-finalization';
import { readStatementTimestamp } from './drizzle-persistence/shared';

export function createDrizzleWorkshopPublicationPersistence():
WorkshopPublicationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readStatementTimestamp,
    readStatus,
    listOperations,
    registerManualRetry,
    claimAttempt,
    renewLease,
    readPlanning,
    readSealedBuild,
    sealBuild,
    listUnverifiedAssetObjectIds,
    listAssetTasks,
    recordPublishedObject,
    readFinalization,
    lockCurrentEligibility,
    lockFinalization,
    materializeRelease,
    completeFinalization,
    finalizeReleasePostCas,
    recordFailure,
  });
}
