import 'server-only';

import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain/snapshot-publication';
import * as Effect from 'effect/Effect';

import { createDrizzleRegistryAvailabilityAuthorityPersistence } from './drizzle-governance-producer';
import {
  readConsumerCachePackages,
  readConsumerCacheRequests,
} from './drizzle-persistence-cache-scope';
import { REGISTRY_REDRIVE_PAGE_SIZE } from './metadata-queue';
import {
  lockNonterminalReleaseRequest,
  prepareRequest,
  readReleaseDocumentObject,
  startRequest,
} from './drizzle-persistence-requests';
import {
  hasPublishedReleases,
  lockPackageWithdrawalReservation,
  readReleasePackageProjection,
} from './drizzle-persistence-metadata';
import {
  completeWithoutPublishing,
  finalizePostCas,
  planIndexSnapshot,
  readPostCasReconciliationState,
  recordObjectVerified,
  recordObjectWritten,
  recordPreCasFailure,
  recordSnapshotReady,
} from './drizzle-persistence-snapshots';
import {
  uuidV7Schema,
  environmentSchema,
  requestIdSchema,
  idempotencyReadInputSchema,
} from './persistence-inputs';
import {
  decodeHeadRow,
  decodeObjectRow,
  decodeRequestRow,
  decodeSnapshotRow,
  parseInput,
  persistenceError,
  protect,
  readHeadRow,
  readObjectRow,
  readRequestByIdempotencyKeyRow,
  readRequestRow,
  readSnapshotByRequestRow,
  readSnapshotRow,
} from './drizzle-persistence-records';
import type { RegistryPublicationPersistence, RegistryPublicationRequestRead } from './persistence';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const isSuperseded = Effect.fn('registry.publication.persistence.is-superseded')(function* (
  transaction: WorkshopDatabaseTransaction,
  request: RegistryPublicationRequestRead,
): Effect.fn.Return<boolean, unknown> {
  const source = request.source;
  switch (source.kind) {
    case 'package_withdrawn':
    case 'package_restored': {
      const [row] = yield* awaitPort(transaction.select({ revision: workshopPackages.availabilityRevision })
        .from(workshopPackages).where(eq(workshopPackages.packageRecordId, source.packageRecordId)));
      return row !== undefined && row.revision > source.availabilityRevision;
    }
    case 'release_yanked':
    case 'release_restored': {
      const [row] = yield* awaitPort(transaction.select({ revision: workshopPackageReleases.availabilityRevision })
        .from(workshopPackageReleases).where(eq(workshopPackageReleases.releaseId, source.releaseId)));
      return row !== undefined && row.revision > source.availabilityRevision;
    }
    case 'publisher_profile_changed': {
      const [row] = yield* awaitPort(transaction.select({ revision: workshopPublisherProfiles.publicProjectionRevision })
        .from(workshopPublisherProfiles).where(eq(workshopPublisherProfiles.publisherId, source.publisherId)));
      return row !== undefined && row.revision > source.publicProjectionRevision;
    }
    default:
      return false;
  }
});

export function createDrizzleRegistryPublicationPersistence():
RegistryPublicationPersistence<WorkshopDatabaseTransaction> {
  const persistence: RegistryPublicationPersistence<WorkshopDatabaseTransaction> = {
    lockNonterminalReleaseRequest: (transaction, input) => protect(
      lockNonterminalReleaseRequest(transaction, input),
    ),
    prepareRequest: (transaction, input) => protect(
      prepareRequest(transaction, input, persistence),
    ),
    startRequest: (transaction, requestId) => protect(startRequest(transaction, requestId)),
    completeWithoutPublishing: (transaction, requestId) => protect(
      completeWithoutPublishing(transaction, requestId),
    ),
    isSuperseded: (transaction, request) => protect(isSuperseded(transaction, request)),
    readCurrentPackageSource: (transaction, request) => protect(Effect.gen(function* () {
      if (
        request.source.kind !== 'package_restored'
        && request.source.kind !== 'package_withdrawn'
      ) throw persistenceError('invalid_input', 'Registry request has no package availability source');
      const authority = createDrizzleRegistryAvailabilityAuthorityPersistence(request.environment, persistence);
      const current = yield* awaitPort(authority.readCurrentPackageAvailabilityTarget(transaction, request.source.packageRecordId));
      if (current.source.availabilityRevision !== request.source.availabilityRevision) return null;
      return registrySnapshotPublicationSourceCodec.encode(current.source);
    })),
    readPendingRequestIds: (transaction, environment, afterRequestId) => protect(Effect.gen(function* () {
      const request = workshopRegistryPublicationRequests;
      const rows = yield* awaitPort(transaction.select({ requestId: request.requestId })
        .from(request)
        .where(and(
          eq(request.environment, parseInput(environmentSchema, environment)),
          inArray(request.status, ['pending', 'running']),
          afterRequestId === undefined ? undefined : gt(request.requestId, parseInput(requestIdSchema, afterRequestId)),
        ))
        // This order is a scan cursor only. Delivery always addresses one request.
        .orderBy(asc(request.requestId))
        .limit(REGISTRY_REDRIVE_PAGE_SIZE + 1));
      return rows.map(({ requestId }) => requestId);
    })),
    readReadySnapshotRequestId: (transaction, environment) => protect(Effect.gen(function* () {
      const snapshot = workshopRegistrySnapshots;
      const rows = yield* awaitPort(transaction.select({ requestId: snapshot.requestId })
        .from(snapshot).where(and(
          eq(snapshot.environment, parseInput(environmentSchema, environment)),
          eq(snapshot.status, 'ready'),
        )).limit(2));
      if (rows.length > 1) {
        throw persistenceError('data_integrity', 'Registry has more than one ready snapshot');
      }
      return rows[0]?.requestId ?? null;
    })),
    readRequest: (transaction, requestIdInput) => protect(Effect.gen(function* () {
      const requestId = parseInput(requestIdSchema, requestIdInput);
      const row = yield* readRequestRow(transaction, requestId);
      return row === null ? null : decodeRequestRow(row);
    })),
    readRequestByIdempotencyKey: (transaction, inputValue) => protect(Effect.gen(function* () {
      const input = parseInput(idempotencyReadInputSchema, inputValue);
      const row = yield* readRequestByIdempotencyKeyRow(
        transaction,
        input.environment,
        input.idempotencyKey,
      );
      return row === null ? null : decodeRequestRow(row);
    })),
    readHead: (transaction, environmentInput) => protect(Effect.gen(function* () {
      const environment = parseInput(environmentSchema, environmentInput);
      const row = yield* readHeadRow(transaction, environment);
      return row === null ? null : decodeHeadRow(row);
    })),
    readSnapshotByRequest: (transaction, requestIdInput) => protect(Effect.gen(function* () {
      const requestId = parseInput(requestIdSchema, requestIdInput);
      const row = yield* readSnapshotByRequestRow(transaction, requestId);
      return row === null ? null : decodeSnapshotRow(row);
    })),
    readSnapshot: (transaction, snapshotIdInput) => protect(Effect.gen(function* () {
      const snapshotId = parseInput(uuidV7Schema, snapshotIdInput);
      const row = yield* readSnapshotRow(transaction, snapshotId);
      return row === null ? null : decodeSnapshotRow(row);
    })),
    readObject: (transaction, objectIdInput) => protect(Effect.gen(function* () {
      const objectId = parseInput(uuidV7Schema, objectIdInput);
      const row = yield* readObjectRow(transaction, objectId);
      return row === null ? null : decodeObjectRow(row);
    })),
    readReleaseDocumentObject: (transaction, fence) => protect(
      readReleaseDocumentObject(transaction, fence),
    ),
    planIndexSnapshot: (transaction, input) => protect(
      planIndexSnapshot(transaction, input),
    ),
    recordObjectWritten: (transaction, input) => protect(
      recordObjectWritten(transaction, input),
    ),
    recordObjectVerified: (transaction, input) => protect(
      recordObjectVerified(transaction, input),
    ),
    recordSnapshotReady: (transaction, input) => protect(
      recordSnapshotReady(transaction, input),
    ),
    recordPreCasFailure: (transaction, input) => protect(
      recordPreCasFailure(transaction, input),
    ),
    readPostCasReconciliationState: (transaction, fence) => protect(
      readPostCasReconciliationState(transaction, fence),
    ),
    readReleasePackageProjection: (transaction, input) => protect(
      readReleasePackageProjection(transaction, input, persistence),
    ),
    lockPackageWithdrawalReservation: (transaction, packageRecordId) => protect(
      lockPackageWithdrawalReservation(transaction, packageRecordId),
    ),
    hasPublishedReleases: (transaction) => protect(
      hasPublishedReleases(transaction),
    ),
    readConsumerCacheRequests: (transaction, requestIds) => protect(
      readConsumerCacheRequests(transaction, requestIds),
    ),
    readConsumerCachePackages: (transaction, input) => protect(
      readConsumerCachePackages(transaction, input),
    ),
    finalizePostCas: (transaction, input, lockedState) => protect(
      finalizePostCas(transaction, input, lockedState),
    ),
  };
  return Object.freeze(persistence);
}
