import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';

import type { WorkshopPublicationPersistence } from './persistence';
import {
  claimAttempt,
  listOperations,
  readStatus,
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
  recordObjectVerified,
  recordObjectWritten,
} from './drizzle-persistence/object-planning';
import {
  completeFinalization,
  finalizeReleasePostCas,
  lockCurrentEligibility,
  lockFinalization,
  materializeRelease,
  readFinalization,
  recordFailure,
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
    recordObjectWritten,
    recordObjectVerified,
    readFinalization,
    lockCurrentEligibility,
    lockFinalization,
    materializeRelease,
    completeFinalization,
    finalizeReleasePostCas,
    recordFailure,
  });
}
