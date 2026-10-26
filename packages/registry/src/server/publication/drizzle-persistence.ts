import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  claimNextRequest,
  lockNonterminalReleaseRequest,
  prepareRequest,
  readReleaseDocumentObject,
  renewClaim,
} from './drizzle-persistence-requests';
import {
  hasPublishedReleases,
  hasQueuedRequests,
  lockPackageWithdrawalReservation,
  readReleasePackageProjection,
} from './drizzle-persistence-metadata';
import {
  finalizePostCas,
  planIndexSnapshot,
  readFinalizedPostCasReconciliationState,
  readPostCasReconciliationState,
  recordObjectVerified,
  recordObjectWritten,
  recordPreCasFailure,
  recordSnapshotReady,
} from './drizzle-persistence-snapshots';
import {
  decodeHeadRow,
  decodeObjectRow,
  decodeRequestRow,
  decodeSnapshotRow,
  environmentSchema,
  idempotencyReadInputSchema,
  parseInput,
  protect,
  readHeadRow,
  readObjectRow,
  readRequestByIdempotencyKeyRow,
  readRequestRow,
  readSnapshotByRequestRow,
  readSnapshotRow,
  requestIdSchema,
  uuidV7Schema,
} from './drizzle-persistence-records';
import type { RegistryPublicationPersistence } from './persistence';

export function createDrizzleRegistryPublicationPersistence():
RegistryPublicationPersistence<WorkshopDatabaseTransaction> {
  const persistence: RegistryPublicationPersistence<WorkshopDatabaseTransaction> = {
    lockNonterminalReleaseRequest: (transaction, input) => protect(
      () => lockNonterminalReleaseRequest(transaction, input),
    ),
    prepareRequest: (transaction, input) => protect(
      () => prepareRequest(transaction, input, persistence),
    ),
    claimNextRequest: (transaction, input) => protect(
      () => claimNextRequest(transaction, input),
    ),
    hasQueuedRequests: (transaction, input) => protect(
      () => hasQueuedRequests(transaction, input),
    ),
    renewClaim: (transaction, input) => protect(
      () => renewClaim(transaction, input),
    ),
    readRequest: (transaction, requestIdInput) => protect(async () => {
      const requestId = parseInput(requestIdSchema, requestIdInput);
      const row = await readRequestRow(transaction, requestId);
      return row === null ? null : decodeRequestRow(row);
    }),
    readRequestByIdempotencyKey: (transaction, inputValue) => protect(async () => {
      const input = parseInput(idempotencyReadInputSchema, inputValue);
      const row = await readRequestByIdempotencyKeyRow(
        transaction,
        input.environment,
        input.idempotencyKey,
      );
      return row === null ? null : decodeRequestRow(row);
    }),
    readHead: (transaction, environmentInput) => protect(async () => {
      const environment = parseInput(environmentSchema, environmentInput);
      const row = await readHeadRow(transaction, environment);
      return row === null ? null : decodeHeadRow(row);
    }),
    readSnapshotByRequest: (transaction, requestIdInput) => protect(async () => {
      const requestId = parseInput(requestIdSchema, requestIdInput);
      const row = await readSnapshotByRequestRow(transaction, requestId);
      return row === null ? null : decodeSnapshotRow(row);
    }),
    readSnapshot: (transaction, snapshotIdInput) => protect(async () => {
      const snapshotId = parseInput(uuidV7Schema, snapshotIdInput);
      const row = await readSnapshotRow(transaction, snapshotId);
      return row === null ? null : decodeSnapshotRow(row);
    }),
    readObject: (transaction, objectIdInput) => protect(async () => {
      const objectId = parseInput(uuidV7Schema, objectIdInput);
      const row = await readObjectRow(transaction, objectId);
      return row === null ? null : decodeObjectRow(row);
    }),
    readReleaseDocumentObject: (transaction, fence) => protect(
      () => readReleaseDocumentObject(transaction, fence),
    ),
    planIndexSnapshot: (transaction, input) => protect(
      () => planIndexSnapshot(transaction, input),
    ),
    recordObjectWritten: (transaction, input) => protect(
      () => recordObjectWritten(transaction, input),
    ),
    recordObjectVerified: (transaction, input) => protect(
      () => recordObjectVerified(transaction, input),
    ),
    recordSnapshotReady: (transaction, input) => protect(
      () => recordSnapshotReady(transaction, input),
    ),
    recordPreCasFailure: (transaction, input) => protect(
      () => recordPreCasFailure(transaction, input),
    ),
    readPostCasReconciliationState: (transaction, fence) => protect(
      () => readPostCasReconciliationState(transaction, fence),
    ),
    readFinalizedPostCasReconciliationState: (transaction, requestId) => protect(
      () => readFinalizedPostCasReconciliationState(transaction, requestId),
    ),
    readReleasePackageProjection: (transaction, input) => protect(
      () => readReleasePackageProjection(transaction, input, persistence),
    ),
    lockPackageWithdrawalReservation: (transaction, packageRecordId) => protect(
      () => lockPackageWithdrawalReservation(transaction, packageRecordId),
    ),
    hasPublishedReleases: (transaction) => protect(
      () => hasPublishedReleases(transaction),
    ),
    finalizePostCas: (transaction, input) => protect(
      () => finalizePostCas(transaction, input),
    ),
  };
  return Object.freeze(persistence);
}
