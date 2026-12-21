import 'server-only';

import { createHash } from 'node:crypto';

import { and, eq, sql } from 'drizzle-orm';

import {
  encodeRegistryCanonicalJson,
  decodeRegistrySnapshotDescriptorWire,
} from '@daoyuan/domain/registry/snapshot';
import { registryIndexPathnameV1, registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  workshopRegistryHeads,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import {
  requestIdSchema,
  planInputSchema,
  verifiedInputSchema,
  writtenInputSchema,
  snapshotReadyInputSchema,
  failureInputSchema,
  finalizePostCasInputSchema,
} from './persistence-inputs';
import {
  assertExactIndexObject,
  assertExactReleaseDocument,
  canonicalEqual,
  decodeHeadRow,
  decodeObjectRow,
  decodeRequestRow,
  decodeSnapshotRow,
  nextHeadUpdatedAt,
  nextObjectUpdatedAt,
  nextSnapshotUpdatedAt,
  nextUpdatedAt,
  normalizeFailure,
  parseInput,
  persistenceError,
  readHeadRow,
  readObjectRow,
  readRequestRow,
  readSnapshotByRequestRow,
  readSnapshotRow,
  storeIdentity,
  type ObjectRow,
} from './drizzle-persistence-records';
import { requireRunningRequest } from './drizzle-persistence-requests';
import {
  type FinalizeRegistryPostCasInput,
  type FinalizeRegistryPostCasResult,
  type PlanRegistryIndexSnapshotInput,
  type PlanRegistryIndexSnapshotResult,
  type RecordRegistryObjectVerifiedInput,
  type RecordRegistryObjectWrittenInput,
  type RecordRegistryPreCasFailureInput,
  type RecordRegistrySnapshotReadyInput,
  type RegistryPostCasReconciliationState,
  type RegistryPublicationObjectRead,
  type RegistryPublicationSnapshotRead,
  registryPublicationFailureCodec,
} from './persistence';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export const planIndexSnapshot = Effect.fn('registry.publication.persistence.plan-index-snapshot')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: PlanRegistryIndexSnapshotInput,
): Effect.fn.Return<PlanRegistryIndexSnapshotResult, unknown> {
  const input = parseInput(planInputSchema, inputValue);
  const request = decodeRequestRow((yield* requireRunningRequest(transaction, input.requestId)));

  const openingDirectory = input.openingDirectory;
  let openingDirectoryObject: RegistryPublicationObjectRead | null = null;
  if (openingDirectory !== null) {
    yield* awaitPort(transaction.insert(workshopRegistryObjects).values({
      objectId: openingDirectory.objectId, environment: request.environment, trustDomain: request.trustDomain,
      storeIdentity: storeIdentity(request.environment), kind: 'opening_directory', releasePublicationId: null, plannedReleaseId: null,
      pathname: openingDirectory.pathname, canonicalSha256: openingDirectory.sha256, canonicalByteLength: openingDirectory.byteLength,
      representationSha256: openingDirectory.sha256, representationByteLength: openingDirectory.byteLength, mediaType: 'application/json', contentEncoding: null,
    }).onConflictDoNothing());
    const [directoryRow] = yield* awaitPort(transaction.select().from(workshopRegistryObjects).where(and(
      eq(workshopRegistryObjects.environment, request.environment), eq(workshopRegistryObjects.kind, 'opening_directory'), eq(workshopRegistryObjects.canonicalSha256, openingDirectory.sha256),
    )).limit(1).for('update'));
    if (!directoryRow || directoryRow.pathname !== openingDirectory.pathname || directoryRow.canonicalByteLength !== openingDirectory.byteLength
      || directoryRow.representationSha256 !== openingDirectory.sha256 || directoryRow.representationByteLength !== openingDirectory.byteLength
      || directoryRow.contentEncoding !== null || directoryRow.releasePublicationId !== null || directoryRow.plannedReleaseId !== null) {
      throw persistenceError('object_conflict', 'Registry opening directory candidate conflicts');
    }
    openingDirectoryObject = decodeObjectRow(directoryRow);
  }

  const existingSnapshotRow = yield* readSnapshotByRequestRow(
    transaction,
    request.requestId,
    true,
  );
  if (existingSnapshotRow !== null) {
    const snapshot = decodeSnapshotRow(existingSnapshotRow);
    const objectRow = yield* readObjectRow(transaction, snapshot.indexObjectId, true);
    if (objectRow === null) {
      throw persistenceError('data_integrity', 'Registry snapshot Index object is missing');
    }
    const indexObject = decodeObjectRow(objectRow);
    const pathname = registryIndexPathnameV1(input.indexSha256);
    assertExactIndexObject(indexObject, {
      environment: request.environment,
      pathname,
      sha256: input.indexSha256,
      byteLength: input.indexByteLength,
    });
    if (
      snapshot.environment !== request.environment
      || snapshot.trustDomain !== request.trustDomain
      || snapshot.generation !== request.allocatedGeneration
      || snapshot.sourceHash !== request.sourceHash
      || snapshot.indexObjectId !== indexObject.objectId
      || snapshot.openingDirectoryObjectId !== (openingDirectoryObject?.objectId ?? null)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry request already owns a different snapshot plan',
      );
    }
    const headRow = yield* readHeadRow(transaction, request.environment, true);
    return Object.freeze({
      changed: false,
      request,
      head: headRow === null ? null : decodeHeadRow(headRow),
      indexObject,
      openingDirectoryObject,
      snapshot,
    });
  }

  if (request.allocatedGeneration === null) {
    throw persistenceError('data_integrity', 'Running Registry request has no generation');
  }
  const headRow = yield* readHeadRow(transaction, request.environment, true);
  const head = headRow === null ? null : decodeHeadRow(headRow);
  const pathname = registryIndexPathnameV1(input.indexSha256);

  const insertedObjects = yield* awaitPort(transaction.insert(workshopRegistryObjects).values({
    objectId: input.indexObjectId,
    environment: request.environment,
    trustDomain: request.trustDomain,
    storeIdentity: storeIdentity(request.environment),
    kind: 'index',
    releasePublicationId: null,
    plannedReleaseId: null,
    pathname,
    canonicalSha256: input.indexSha256,
    canonicalByteLength: input.indexByteLength,
    representationSha256: input.indexSha256,
    representationByteLength: input.indexByteLength,
    mediaType: 'application/json',
    contentEncoding: null,
  }).onConflictDoNothing().returning({ objectId: workshopRegistryObjects.objectId }));

  const [indexObjectRow] = yield* awaitPort(transaction.select().from(workshopRegistryObjects)
    .where(and(
      eq(workshopRegistryObjects.environment, request.environment),
      eq(workshopRegistryObjects.kind, 'index'),
      eq(workshopRegistryObjects.canonicalSha256, input.indexSha256),
    ))
    .limit(1)
    .for('update'));
  if (indexObjectRow === undefined) {
    throw persistenceError('object_conflict', 'Registry Index candidate conflicts');
  }
  const indexObject = decodeObjectRow(indexObjectRow);
  assertExactIndexObject(indexObject, {
    environment: request.environment,
    pathname,
    sha256: input.indexSha256,
    byteLength: input.indexByteLength,
  });

  const insertedSnapshots = yield* awaitPort(transaction.insert(workshopRegistrySnapshots).values({
    snapshotId: input.snapshotId,
    requestId: request.requestId,
    previousSnapshotId: head?.snapshotId ?? null,
    environment: request.environment,
    trustDomain: request.trustDomain,
    generation: BigInt(request.allocatedGeneration),
    sourceHash: request.sourceHash,
    indexObjectId: indexObject.objectId,
    openingDirectoryObjectId: openingDirectoryObject?.objectId ?? null,
    // An exact replay keeps the first plan's fact: the same base and source
    // compose the same change.
    publisherProjectionChanged: input.publisherProjectionChanged,
    expectedCurrentEtag: head?.currentEtag ?? null,
    expectedHeadRevision: head?.revision ?? null,
  }).onConflictDoNothing().returning({ snapshotId: workshopRegistrySnapshots.snapshotId }));

  const snapshotRow = yield* readSnapshotByRequestRow(
    transaction,
    request.requestId,
    true,
  );
  if (snapshotRow === null) {
    throw persistenceError('state_conflict', 'Registry snapshot candidate conflicts');
  }
  const snapshot = decodeSnapshotRow(snapshotRow);
  if (
    snapshot.previousSnapshotId !== (head?.snapshotId ?? null)
    || snapshot.expectedCurrentEtag !== (head?.currentEtag ?? null)
    || snapshot.expectedHeadRevision !== (head?.revision ?? null)
    || snapshot.indexObjectId !== indexObject.objectId
    || snapshot.openingDirectoryObjectId !== (openingDirectoryObject?.objectId ?? null)
    || snapshot.generation !== request.allocatedGeneration
    || snapshot.sourceHash !== request.sourceHash
  ) {
    throw persistenceError('state_conflict', 'Registry snapshot plan lost its head lineage');
  }

  return Object.freeze({
    changed: insertedObjects.length === 1 || insertedSnapshots.length === 1,
    request,
    head,
    indexObject,
    openingDirectoryObject,
    snapshot,
  });
});

const requireRequestObject = Effect.fn('registry.publication.persistence.require-request-object')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
  objectId: string,
): Effect.fn.Return<ObjectRow, unknown> {
  const requestRow = yield* requireRunningRequest(transaction, requestId);
  const objectRow = yield* readObjectRow(transaction, objectId, true);
  if (objectRow === null) {
    throw persistenceError('not_found', 'Registry publication object was not found');
  }
  if (objectRow.kind === 'release_document') {
    if (
      requestRow.kind !== 'release_published'
      || requestRow.releasePublicationId !== objectRow.releasePublicationId
      || requestRow.plannedReleaseId !== objectRow.plannedReleaseId
    ) {
      throw persistenceError('state_conflict', 'Registry object does not belong to the request');
    }
  } else {
    const snapshot = yield* readSnapshotByRequestRow(transaction, requestRow.requestId, true);
    if ((objectRow.kind === 'opening_directory' ? snapshot?.openingDirectoryObjectId : snapshot?.indexObjectId) !== objectRow.objectId) {
      throw persistenceError('state_conflict', 'Registry object does not belong to the request');
    }
  }
  return objectRow;
});

export const recordObjectWritten = Effect.fn('registry.publication.persistence.record-object-written')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryObjectWrittenInput,
): Effect.fn.Return<RegistryPublicationObjectRead, unknown> {
  const input = parseInput(writtenInputSchema, inputValue);
  const objectRow = yield* requireRequestObject(
    transaction,
    input.requestId,
    input.objectId,
  );
  const object = decodeObjectRow(objectRow);
  if (object.status !== 'planned') {
    if (object.url === input.url && object.etag === input.etag) return object;
    throw persistenceError(
      'object_conflict',
      'Registry object was written with a different provider identity',
    );
  }

  const [written] = yield* awaitPort(transaction.update(workshopRegistryObjects).set({
    status: 'written',
    url: input.url,
    etag: input.etag,
    writtenAt: sql`statement_timestamp()`,
    updatedAt: nextObjectUpdatedAt,
  }).where(and(
    eq(workshopRegistryObjects.objectId, input.objectId),
    eq(workshopRegistryObjects.status, 'planned'),
  )).returning());
  if (written === undefined) {
    throw persistenceError('object_conflict', 'Registry object write lost its state');
  }
  return decodeObjectRow(written);
});

export const recordObjectVerified = Effect.fn('registry.publication.persistence.record-object-verified')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryObjectVerifiedInput,
): Effect.fn.Return<RegistryPublicationObjectRead, unknown> {
  const input = parseInput(verifiedInputSchema, inputValue);
  const objectRow = yield* requireRequestObject(
    transaction,
    input.requestId,
    input.objectId,
  );
  const object = decodeObjectRow(objectRow);
  if (object.status === 'verified') return object;
  if (object.status !== 'written') {
    throw persistenceError(
      'state_conflict',
      'Registry object must be written before verification',
    );
  }

  const [verified] = yield* awaitPort(transaction.update(workshopRegistryObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedAt: nextObjectUpdatedAt,
  }).where(and(
    eq(workshopRegistryObjects.objectId, input.objectId),
    eq(workshopRegistryObjects.status, 'written'),
  )).returning());
  if (verified === undefined) {
    throw persistenceError('object_conflict', 'Registry object verification lost its state');
  }
  return decodeObjectRow(verified);
});

function normalizeDescriptor(input: unknown): Readonly<{
  descriptor: ReturnType<typeof decodeRegistrySnapshotDescriptorWire>;
  hash: string;
}> {
  try {
    const descriptor = decodeRegistrySnapshotDescriptorWire(input);
    const canonical = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).canonicalJson;
    return Object.freeze({
      descriptor,
      hash: createHash('sha256').update(canonical, 'utf8').digest('hex'),
    });
  } catch (error) {
    throw persistenceError(
      'invalid_input',
      'Registry snapshot descriptor is invalid',
      error,
    );
  }
}

export const recordSnapshotReady = Effect.fn('registry.publication.persistence.record-snapshot-ready')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistrySnapshotReadyInput,
): Effect.fn.Return<RegistryPublicationSnapshotRead, unknown> {
  const input = parseInput(snapshotReadyInputSchema, inputValue);
  const requestRow = yield* requireRunningRequest(transaction, input.requestId);
  const snapshotRow = yield* readSnapshotRow(transaction, input.snapshotId, true);
  if (snapshotRow === null || snapshotRow.requestId !== requestRow.requestId) {
    throw persistenceError('not_found', 'Registry request snapshot was not found');
  }
  const descriptor = normalizeDescriptor(input.descriptorEnvelope);
  if (
    descriptor.descriptor.trustDomain !== requestRow.trustDomain
    || descriptor.descriptor.generation !== requestRow.allocatedGeneration?.toString()
    || descriptor.descriptor.indexPath !== snapshotRow.indexPathname
    || descriptor.descriptor.indexSha256 !== snapshotRow.indexSha256
    || descriptor.descriptor.indexByteLength !== snapshotRow.indexByteLength
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry descriptor does not match its frozen snapshot plan',
    );
  }
  const indexObjectRow = yield* readObjectRow(
    transaction,
    snapshotRow.indexObjectId,
    true,
  );
  if (indexObjectRow?.status !== 'verified') {
    throw persistenceError(
      'state_conflict',
      'Registry snapshot requires a verified Index object',
    );
  }
  if (snapshotRow.openingDirectoryObjectId !== null) {
    const directory = yield* readObjectRow(transaction, snapshotRow.openingDirectoryObjectId, true);
    if (directory?.status !== 'verified' || directory.kind !== 'opening_directory' || directory.environment !== snapshotRow.environment) {
      throw persistenceError('state_conflict', 'Registry snapshot requires a verified opening directory');
    }
  }
  if (requestRow.kind === 'release_published') {
    if (requestRow.plannedReleaseId === null) {
      throw persistenceError(
        'data_integrity',
        'Registry release request has no planned release identity',
      );
    }
    const [document] = yield* awaitPort(transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, requestRow.environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        eq(workshopRegistryObjects.plannedReleaseId, requestRow.plannedReleaseId),
      ))
      .limit(1)
      .for('share'));
    if (document?.status !== 'verified') {
      throw persistenceError(
        'state_conflict',
        'Registry release snapshot requires a verified ReleaseDocument',
      );
    }
  }

  if (snapshotRow.status !== 'building') {
    const snapshot = decodeSnapshotRow(snapshotRow);
    if (
      snapshot.status !== 'failed'
      && snapshot.descriptorHash === descriptor.hash
      && snapshot.descriptor !== null
      && canonicalEqual(snapshot.descriptor, descriptor.descriptor)
    ) {
      return snapshot;
    }
    throw persistenceError(
      'state_conflict',
      'Registry snapshot is already sealed with different facts',
    );
  }

  const [ready] = yield* awaitPort(transaction.update(workshopRegistrySnapshots).set({
    status: 'ready',
    descriptorEnvelope: descriptor.descriptor,
    descriptorHash: descriptor.hash,
    objectsVerifiedAt: sql`statement_timestamp()`,
    updatedAt: nextSnapshotUpdatedAt,
  }).where(and(
    eq(workshopRegistrySnapshots.snapshotId, input.snapshotId),
    eq(workshopRegistrySnapshots.status, 'building'),
  )).returning());
  if (ready === undefined) {
    throw persistenceError('state_conflict', 'Registry snapshot seal lost its state');
  }
  return decodeSnapshotRow({ ...snapshotRow, ...ready });
});

export const recordPreCasFailure = Effect.fn('registry.publication.persistence.record-pre-cas-failure')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryPreCasFailureInput,
): Effect.fn.Return<Readonly<{ changed: boolean }>, unknown> {
  const input = parseInput(failureInputSchema, inputValue);
  const failure = normalizeFailure(input.failureEnvelope);
  const requestRow = yield* readRequestRow(transaction, input.requestId, true);
  if (requestRow === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  if (requestRow.status === 'failed') {
    const request = decodeRequestRow(requestRow);
    if (
      request.failure?.hash === failure.hash
      && canonicalEqual(request.failure.envelope, failure.envelope)
    ) {
      return Object.freeze({ changed: false });
    }
    throw persistenceError(
      'state_conflict',
      'Registry request already failed with a different reason',
    );
  }
  const request = yield* requireRunningRequest(transaction, input.requestId);
  const snapshotRow = yield* readSnapshotByRequestRow(transaction, request.requestId, true);
  if (
    snapshotRow?.status === 'ready'
    || snapshotRow?.status === 'published'
  ) {
    throw persistenceError(
      'post_cas_reconciliation_required',
      'Registry current pointer may switch; reconcile instead of failing',
    );
  }
  if (snapshotRow !== null && snapshotRow.status !== 'failed') {
    yield* awaitPort(transaction.update(workshopRegistrySnapshots).set({
      status: 'failed',
      failedAt: sql`statement_timestamp()`,
      failureEnvelope: failure.envelope,
      failureHash: failure.hash,
      updatedAt: nextSnapshotUpdatedAt,
    }).where(and(
      eq(workshopRegistrySnapshots.snapshotId, snapshotRow.snapshotId),
      eq(workshopRegistrySnapshots.status, snapshotRow.status),
    )));
  }

  const [failed] = yield* awaitPort(transaction.update(workshopRegistryPublicationRequests).set({
    status: 'failed',
    failureEnvelope: failure.envelope,
    failureHash: failure.hash,
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(and(
    eq(workshopRegistryPublicationRequests.requestId, request.requestId),
    eq(workshopRegistryPublicationRequests.status, 'running'),
  )).returning({ requestId: workshopRegistryPublicationRequests.requestId }));
  if (failed === undefined) {
    throw persistenceError('state_conflict', 'Registry request could not be failed');
  }
  return Object.freeze({ changed: true });
});

/** The caller has verified that the private current pointer did not move. */
export const completeWithoutPublishing = Effect.fn('registry.publication.persistence.complete-without-publishing')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
): Effect.fn.Return<boolean, unknown> {
  const request = yield* requireRunningRequest(transaction, requestId);
  const snapshot = yield* readSnapshotByRequestRow(transaction, requestId, true);
  if (request.kind === 'release_published' || snapshot?.status === 'published') {
    throw persistenceError('state_conflict', 'Registry request cannot be superseded');
  }
  if (snapshot !== null) {
    const failure = normalizeFailure(registryPublicationFailureCodec.encode({
      code: 'REGISTRY_REQUEST_SUPERSEDED',
      phase: 'compose',
      retryable: false,
    }));
    yield* awaitPort(transaction.update(workshopRegistrySnapshots).set({
      status: 'failed',
      failedAt: sql`statement_timestamp()`,
      failureEnvelope: failure.envelope,
      failureHash: failure.hash,
      updatedAt: nextSnapshotUpdatedAt,
    }).where(eq(workshopRegistrySnapshots.snapshotId, snapshot.snapshotId)));
  }
  const [completed] = yield* awaitPort(transaction.update(workshopRegistryPublicationRequests).set({
    status: 'succeeded',
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(eq(workshopRegistryPublicationRequests.requestId, requestId))
    .returning({ requestId: workshopRegistryPublicationRequests.requestId }));
  return completed !== undefined;
});

export const readPostCasReconciliationState = Effect.fn('registry.publication.persistence.read-post-cas-reconciliation-state')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestIdInput: string,
): Effect.fn.Return<RegistryPostCasReconciliationState, unknown> {
  const requestId = parseInput(requestIdSchema, requestIdInput);
  const row = yield* readRequestRow(transaction, requestId, true);
  if (row === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const initial = decodeRequestRow(row);

  let state: RegistryPostCasReconciliationState['state'];
  if (initial.status === 'running') {
    state = 'ready_for_finalize';
  } else if (initial.status === 'succeeded') {
    state = 'already_finalized';
  } else {
    throw persistenceError(
      'state_conflict',
      'Registry request is not reconcilable after pointer publication',
    );
  }

  const snapshotRow = yield* readSnapshotByRequestRow(
    transaction,
    initial.requestId,
    true,
  );
  if (snapshotRow === null) {
    throw persistenceError('data_integrity', 'Registry request snapshot is missing');
  }
  const snapshot = decodeSnapshotRow(snapshotRow);
  if (
    (state === 'ready_for_finalize' && snapshot.status !== 'ready')
    || (
      state === 'already_finalized'
      && snapshot.status !== 'published'
    )
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry snapshot state does not match its reconciliation phase',
    );
  }

  const headRow = yield* readHeadRow(transaction, initial.environment, true);
  const head = headRow === null ? null : decodeHeadRow(headRow);
  if (state === 'ready_for_finalize') {
    if (
      (snapshot.previousSnapshotId === null && head !== null)
      || (snapshot.previousSnapshotId !== null
        && (
          head?.snapshotId !== snapshot.previousSnapshotId
          || head.currentEtag !== snapshot.expectedCurrentEtag
          || head.revision !== snapshot.expectedHeadRevision
        ))
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry head no longer matches the snapshot CAS lineage',
      );
    }
  }

  const previousRow = snapshot.previousSnapshotId === null
    ? null
    : (yield* readSnapshotRow(transaction, snapshot.previousSnapshotId, true));
  if (snapshot.previousSnapshotId !== null && previousRow === null) {
    throw persistenceError('data_integrity', 'Registry previous snapshot is missing');
  }
  const indexObjectRow = yield* readObjectRow(
    transaction,
    snapshot.indexObjectId,
    true,
  );
  if (indexObjectRow === null || indexObjectRow.status !== 'verified') {
    throw persistenceError('data_integrity', 'Registry verified Index object is missing');
  }
  const indexObject = decodeObjectRow(indexObjectRow);
  assertExactIndexObject(indexObject, {
    environment: snapshot.environment,
    pathname: snapshot.indexPathname,
    sha256: snapshot.indexSha256,
    byteLength: snapshot.indexByteLength,
  });

  let releaseDocumentObject: RegistryPublicationObjectRead | null = null;
  if (snapshot.openingDirectoryObjectId !== null) {
    const directory = yield* readObjectRow(transaction, snapshot.openingDirectoryObjectId, true);
    if (directory?.status !== 'verified' || directory.kind !== 'opening_directory' || directory.environment !== snapshot.environment) {
      throw persistenceError('data_integrity', 'Registry snapshot opening directory is not verified');
    }
  }
  if (initial.kind === 'release_published') {
    if (
      initial.source.kind !== 'release_published'
      || initial.plannedReleaseId === null
      || initial.plannedReleaseId !== initial.source.plannedReleaseId
      || initial.releasePublicationId !== initial.source.releasePublicationId
    ) {
      throw persistenceError(
        'data_integrity',
        'Registry release request has invalid frozen lineage',
      );
    }
    const [documentRow] = yield* awaitPort(transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, initial.environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        eq(workshopRegistryObjects.plannedReleaseId, initial.plannedReleaseId),
      ))
      .limit(1)
      .for('update'));
    if (documentRow === undefined || documentRow.status !== 'verified') {
      throw persistenceError(
        'data_integrity',
        'Registry verified ReleaseDocument is missing',
      );
    }
    releaseDocumentObject = decodeObjectRow(documentRow);
    assertExactReleaseDocument(
      releaseDocumentObject,
      initial.source,
      initial.environment,
    );
  }

  return Object.freeze({
    state,
    request: initial,
    snapshot,
    expectedPreviousSnapshot: previousRow === null
      ? null
      : decodeSnapshotRow(previousRow),
    head,
    indexObject,
    releaseDocumentObject,
  });
});

/**
 * `lockedState` is this transaction's readPostCasReconciliationState of the
 * same request. Every write below stays CAS-guarded on the rows it read.
 */
export const finalizePostCas = Effect.fn('registry.publication.persistence.finalize-post-cas')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: FinalizeRegistryPostCasInput,
  lockedState?: RegistryPostCasReconciliationState,
): Effect.fn.Return<FinalizeRegistryPostCasResult, unknown> {
  const input = parseInput(finalizePostCasInputSchema, inputValue);
  const state = lockedState ?? (yield* readPostCasReconciliationState(transaction, input.requestId));
  if (state.request.requestId !== input.requestId) {
    throw persistenceError(
      'data_integrity',
      'Registry reconciliation state belongs to another request',
    );
  }
  if (state.snapshot.snapshotId !== input.snapshotId) {
    throw persistenceError(
      'state_conflict',
      'Registry CAS result does not identify the request snapshot',
    );
  }

  if (state.state === 'already_finalized') {
    if (
      state.snapshot.publishedPointerEtag !== input.currentEtag
      || state.head?.currentEtag !== input.currentEtag
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry request was finalized with a different pointer identity',
      );
    }
    return Object.freeze({
      changed: false,
      generation: state.snapshot.generation,
    });
  }

  const snapshot = state.snapshot;
  if (snapshot.descriptorHash === null) {
    throw persistenceError('data_integrity', 'Ready Registry snapshot has no descriptor hash');
  }

  if (state.expectedPreviousSnapshot !== null) {
    const previousCurrentEtag = state.expectedPreviousSnapshot.publishedPointerEtag;
    if (previousCurrentEtag === null) {
      throw persistenceError(
        'data_integrity',
        'Registry previous current snapshot has no pointer identity',
      );
    }
    if (
      state.expectedPreviousSnapshot.status !== 'published'
      || previousCurrentEtag !== snapshot.expectedCurrentEtag
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry previous snapshot lost its immutable CAS lineage',
      );
    }
  }

  const [current] = yield* awaitPort(transaction.update(workshopRegistrySnapshots).set({
    status: 'published',
    publishedPointerEtag: input.currentEtag,
    publishedAt: sql`statement_timestamp()`,
    updatedAt: nextSnapshotUpdatedAt,
  }).where(and(
    eq(workshopRegistrySnapshots.snapshotId, snapshot.snapshotId),
    eq(workshopRegistrySnapshots.status, 'ready'),
  )).returning());
  if (current === undefined) {
    throw persistenceError('state_conflict', 'Registry current snapshot transition was lost');
  }
  const currentSnapshot = decodeSnapshotRow({ ...snapshot, ...current });
  const descriptorHash = currentSnapshot.descriptorHash;
  if (descriptorHash === null) {
    throw persistenceError(
      'data_integrity',
      'Current Registry snapshot has no descriptor hash',
    );
  }

  if (state.head === null) {
    const [head] = yield* awaitPort(transaction.insert(workshopRegistryHeads).values({
      trustDomain: currentSnapshot.trustDomain,
      snapshotId: currentSnapshot.snapshotId,
      revision: 0,
    }).returning({ snapshotId: workshopRegistryHeads.snapshotId }));
    if (head === undefined) {
      throw persistenceError('state_conflict', 'Registry bootstrap head was not created');
    }
  } else {
    const [head] = yield* awaitPort(transaction.update(workshopRegistryHeads).set({
      snapshotId: currentSnapshot.snapshotId,
      revision: sql`${workshopRegistryHeads.revision} + 1`,
      updatedAt: nextHeadUpdatedAt,
    }).where(and(
      eq(workshopRegistryHeads.trustDomain, state.head.trustDomain),
      eq(workshopRegistryHeads.snapshotId, state.head.snapshotId),
      eq(workshopRegistryHeads.revision, state.head.revision),
    )).returning({ snapshotId: workshopRegistryHeads.snapshotId }));
    if (head === undefined) {
      throw persistenceError('state_conflict', 'Registry head CAS transition was lost');
    }
  }

  const [completed] = yield* awaitPort(transaction.update(workshopRegistryPublicationRequests).set({
    status: 'succeeded',
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(and(
    eq(workshopRegistryPublicationRequests.requestId, state.request.requestId),
    eq(workshopRegistryPublicationRequests.status, 'running'),
  )).returning({ requestId: workshopRegistryPublicationRequests.requestId }));
  if (completed === undefined) {
    throw persistenceError('state_conflict', 'Registry request could not be completed');
  }

  return Object.freeze({ changed: true, generation: currentSnapshot.generation });
});
