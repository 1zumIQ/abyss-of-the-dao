import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';

import type { WorkshopPublicationPersistence } from './persistence';
import {
  claimAttempt,
  listOperations,
  prepareWorkflowDispatch,
  readStatus,
  recordStartFailure,
  recordWorkflowStarted,
  registerManualRetry,
  renewLease,
} from './drizzle-persistence/attempt-lifecycle';
import {
  freezeBuild,
  readArtifactBuild,
} from './drizzle-persistence/artifact-build';
import {
  listAssetTasks,
  listUnverifiedAssetObjectIds,
  planObjects,
  readPlanning,
  recordObjectVerified,
  recordObjectWritten,
} from './drizzle-persistence/object-planning';
import {
  completeFinalization,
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
    prepareWorkflowDispatch,
    registerManualRetry,
    recordStartFailure,
    recordWorkflowStarted,
    claimAttempt,
    renewLease,
    readPlanning,
    planObjects,
    listUnverifiedAssetObjectIds,
    listAssetTasks,
    recordObjectWritten,
    recordObjectVerified,
    readArtifactBuild,
    freezeBuild,
    readFinalization,
    lockCurrentEligibility,
    lockFinalization,
    materializeRelease,
    completeFinalization,
    recordFailure,
  });
}
