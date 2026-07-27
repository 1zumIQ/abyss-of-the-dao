import 'server-only';

import { createHash } from 'node:crypto';

import { and, eq, sql } from 'drizzle-orm';

import {
  decodeRegistrySnapshotDescriptorWire,
  encodeRegistryCanonicalJson,
  registrySnapshotDescriptorWireSchemaV1,
} from '@/modules/registry/domain';
import {
  workshopPackageReleaseRegistryStates,
  workshopRegistryHeads,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@/platform/database/schema';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';

import {
  acquireWriterLock,
  assertExactIndexObject,
  assertExactReleaseDocument,
  canonicalEqual,
  decodeHeadRow,
  decodeObjectRow,
  decodeRequestRow,
  decodeSnapshotRow,
  failureInputSchema,
  fenceSchema,
  finalizePostCasInputSchema,
  nextHeadUpdatedAt,
  nextObjectUpdatedAt,
  nextSnapshotUpdatedAt,
  nextUpdatedAt,
  normalizeFailure,
  parseInput,
  persistenceError,
  planInputSchema,
  readHeadRow,
  readObjectRow,
  readRequestRow,
  requestIdSchema,
  readSnapshotByRequestRow,
  readSnapshotRow,
  snapshotReadyInputSchema,
  storeIdentity,
  verifiedInputSchema,
  writtenInputSchema,
  type ObjectRow,
} from './drizzle-persistence-records';
import { requireLiveFence } from './drizzle-persistence-requests';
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
  type RegistryPublicationFence,
  type RegistryPublicationObjectRead,
  type RegistryPublicationSnapshotRead,
} from './persistence';

type RegistryStateRow = typeof workshopPackageReleaseRegistryStates.$inferSelect;

export async function planIndexSnapshot(
  transaction: WorkshopDatabaseTransaction,
  inputValue: PlanRegistryIndexSnapshotInput,
): Promise<PlanRegistryIndexSnapshotResult> {
  const input = parseInput(planInputSchema, inputValue);
  const observedRequestRow = await readRequestRow(
    transaction,
    input.fence.requestId,
  );
  if (observedRequestRow === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const observedRequest = decodeRequestRow(observedRequestRow);
  await acquireWriterLock(transaction, observedRequest.trustDomain);
  const requestRow = await requireLiveFence(transaction, input.fence);
  const request = decodeRequestRow(requestRow);
  if (request.trustDomain !== observedRequest.trustDomain) {
    throw persistenceError('data_integrity', 'Registry request trust domain changed');
  }

  const existingSnapshotRow = await readSnapshotByRequestRow(
    transaction,
    request.requestId,
    true,
  );
  if (existingSnapshotRow !== null) {
    const snapshot = decodeSnapshotRow(existingSnapshotRow);
    const objectRow = await readObjectRow(transaction, snapshot.indexObjectId, true);
    if (objectRow === null) {
      throw persistenceError('data_integrity', 'Registry snapshot Index object is missing');
    }
    const indexObject = decodeObjectRow(objectRow);
    const pathname = `workshop-static/registry/v1/indexes/${input.indexSha256}.json`;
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
      || snapshot.indexPathname !== pathname
      || snapshot.indexSha256 !== input.indexSha256
      || snapshot.indexByteLength !== input.indexByteLength
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry request already owns a different snapshot plan',
      );
    }
    const headRow = await readHeadRow(transaction, request.environment, true);
    return Object.freeze({
      changed: false,
      request,
      head: headRow === null ? null : decodeHeadRow(headRow),
      indexObject,
      snapshot,
    });
  }

  if (request.allocatedGeneration === null) {
    throw persistenceError('data_integrity', 'Running Registry request has no generation');
  }
  const headRow = await readHeadRow(transaction, request.environment, true);
  const head = headRow === null ? null : decodeHeadRow(headRow);
  const pathname = `workshop-static/registry/v1/indexes/${input.indexSha256}.json`;

  const insertedObjects = await transaction.insert(workshopRegistryObjects).values({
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
  }).onConflictDoNothing().returning({ objectId: workshopRegistryObjects.objectId });

  const [indexObjectRow] = await transaction.select().from(workshopRegistryObjects)
    .where(and(
      eq(workshopRegistryObjects.environment, request.environment),
      eq(workshopRegistryObjects.kind, 'index'),
      eq(workshopRegistryObjects.canonicalSha256, input.indexSha256),
    ))
    .limit(1)
    .for('update');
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

  const insertedSnapshots = await transaction.insert(workshopRegistrySnapshots).values({
    snapshotId: input.snapshotId,
    requestId: request.requestId,
    previousSnapshotId: head?.snapshotId ?? null,
    environment: request.environment,
    trustDomain: request.trustDomain,
    generation: BigInt(request.allocatedGeneration),
    sourceHash: request.sourceHash,
    indexObjectId: indexObject.objectId,
    indexPathname: pathname,
    indexSha256: input.indexSha256,
    indexByteLength: input.indexByteLength,
    expectedCurrentEtag: head?.currentEtag ?? null,
    expectedHeadRevision: head?.revision ?? null,
  }).onConflictDoNothing().returning({ snapshotId: workshopRegistrySnapshots.snapshotId });

  const snapshotRow = await readSnapshotByRequestRow(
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
    snapshot,
  });
}

async function requireFencedObject(
  transaction: WorkshopDatabaseTransaction,
  fence: RegistryPublicationFence,
  objectId: string,
): Promise<ObjectRow> {
  const requestRow = await requireLiveFence(transaction, fence);
  const objectRow = await readObjectRow(transaction, objectId, true);
  if (objectRow === null) {
    throw persistenceError('not_found', 'Registry publication object was not found');
  }
  if (objectRow.kind === 'release_document') {
    if (
      requestRow.kind !== 'release_published'
      || requestRow.releasePublicationId !== objectRow.releasePublicationId
      || requestRow.plannedReleaseId !== objectRow.plannedReleaseId
    ) {
      throw persistenceError('fence_lost', 'Registry object is outside the request fence');
    }
  } else {
    const snapshot = await readSnapshotByRequestRow(transaction, requestRow.requestId, true);
    if (snapshot?.indexObjectId !== objectRow.objectId) {
      throw persistenceError('fence_lost', 'Registry object is outside the request fence');
    }
  }
  return objectRow;
}

export async function recordObjectWritten(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryObjectWrittenInput,
): Promise<RegistryPublicationObjectRead> {
  const input = parseInput(writtenInputSchema, inputValue);
  const objectRow = await requireFencedObject(
    transaction,
    input.fence,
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

  const [written] = await transaction.update(workshopRegistryObjects).set({
    status: 'written',
    url: input.url,
    etag: input.etag,
    writtenAt: sql`statement_timestamp()`,
    updatedAt: nextObjectUpdatedAt,
  }).where(and(
    eq(workshopRegistryObjects.objectId, input.objectId),
    eq(workshopRegistryObjects.status, 'planned'),
  )).returning();
  if (written === undefined) {
    throw persistenceError('object_conflict', 'Registry object write lost its state');
  }
  return decodeObjectRow(written);
}

export async function recordObjectVerified(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryObjectVerifiedInput,
): Promise<RegistryPublicationObjectRead> {
  const input = parseInput(verifiedInputSchema, inputValue);
  const objectRow = await requireFencedObject(
    transaction,
    input.fence,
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

  const [verified] = await transaction.update(workshopRegistryObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedAt: nextObjectUpdatedAt,
  }).where(and(
    eq(workshopRegistryObjects.objectId, input.objectId),
    eq(workshopRegistryObjects.status, 'written'),
  )).returning();
  if (verified === undefined) {
    throw persistenceError('object_conflict', 'Registry object verification lost its state');
  }
  return decodeObjectRow(verified);
}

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

export async function recordSnapshotReady(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistrySnapshotReadyInput,
): Promise<RegistryPublicationSnapshotRead> {
  const input = parseInput(snapshotReadyInputSchema, inputValue);
  const requestRow = await requireLiveFence(transaction, input.fence);
  const snapshotRow = await readSnapshotRow(transaction, input.snapshotId, true);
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
  const indexObjectRow = await readObjectRow(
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
  if (requestRow.kind === 'release_published') {
    if (requestRow.plannedReleaseId === null) {
      throw persistenceError(
        'data_integrity',
        'Registry release request has no planned release identity',
      );
    }
    const [document] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, requestRow.environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        eq(workshopRegistryObjects.plannedReleaseId, requestRow.plannedReleaseId),
      ))
      .limit(1)
      .for('share');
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

  const [ready] = await transaction.update(workshopRegistrySnapshots).set({
    status: 'ready',
    descriptorEnvelope: descriptor.descriptor,
    descriptorHash: descriptor.hash,
    signatureAlgorithm: descriptor.descriptor.signature.algorithm,
    signingKeyId: descriptor.descriptor.signature.keyId,
    descriptorCreatedAt: new Date(descriptor.descriptor.createdAt),
    descriptorExpiresAt: new Date(descriptor.descriptor.expiresAt),
    objectsVerifiedAt: sql`statement_timestamp()`,
    updatedAt: nextSnapshotUpdatedAt,
  }).where(and(
    eq(workshopRegistrySnapshots.snapshotId, input.snapshotId),
    eq(workshopRegistrySnapshots.status, 'building'),
  )).returning();
  if (ready === undefined) {
    throw persistenceError('state_conflict', 'Registry snapshot seal lost its state');
  }
  return decodeSnapshotRow(ready);
}

export async function recordPreCasFailure(
  transaction: WorkshopDatabaseTransaction,
  inputValue: RecordRegistryPreCasFailureInput,
): Promise<Readonly<{ changed: boolean }>> {
  const input = parseInput(failureInputSchema, inputValue);
  const failure = normalizeFailure(input.failureEnvelope);
  const requestRow = await readRequestRow(transaction, input.requestId, true);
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
  const request = await requireLiveFence(transaction, {
    requestId: input.requestId,
    claimToken: input.claimToken,
  });
  const snapshotRow = await readSnapshotByRequestRow(transaction, request.requestId, true);
  if (
    snapshotRow?.status === 'ready'
    || snapshotRow?.status === 'current'
    || snapshotRow?.status === 'superseded'
  ) {
    throw persistenceError(
      'post_cas_reconciliation_required',
      'Registry current pointer may switch; reconcile instead of failing',
    );
  }
  if (snapshotRow !== null && snapshotRow.status !== 'failed') {
    await transaction.update(workshopRegistrySnapshots).set({
      status: 'failed',
      failedAt: sql`statement_timestamp()`,
      failureEnvelope: failure.envelope,
      failureHash: failure.hash,
      updatedAt: nextSnapshotUpdatedAt,
    }).where(and(
      eq(workshopRegistrySnapshots.snapshotId, snapshotRow.snapshotId),
      eq(workshopRegistrySnapshots.status, snapshotRow.status),
    ));
  }

  const [failed] = await transaction.update(workshopRegistryPublicationRequests).set({
    status: 'failed',
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    failureEnvelope: failure.envelope,
    failureHash: failure.hash,
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(and(
    eq(workshopRegistryPublicationRequests.requestId, request.requestId),
    eq(workshopRegistryPublicationRequests.status, 'running'),
    eq(workshopRegistryPublicationRequests.claimToken, input.claimToken),
  )).returning({ requestId: workshopRegistryPublicationRequests.requestId });
  if (failed === undefined) {
    throw persistenceError('fence_lost', 'Registry failure recording lost its fence');
  }
  return Object.freeze({ changed: true });
}

type ReconciliationReadIdentity =
  | Readonly<{ kind: 'fenced'; fence: RegistryPublicationFence }>
  | Readonly<{ kind: 'finalized'; requestId: string }>;

async function readReconciliationState(
  transaction: WorkshopDatabaseTransaction,
  identity: ReconciliationReadIdentity,
): Promise<RegistryPostCasReconciliationState> {
  const fence = identity.kind === 'fenced'
    ? parseInput(fenceSchema, identity.fence)
    : null;
  const requestId = identity.kind === 'fenced'
    ? fence!.requestId
    : parseInput(requestIdSchema, identity.requestId);
  const observedRequest = await readRequestRow(transaction, requestId);
  if (observedRequest === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const observed = decodeRequestRow(observedRequest);
  await acquireWriterLock(transaction, observed.trustDomain);
  const initialRequest = await readRequestRow(transaction, requestId, true);
  if (initialRequest === null) {
    throw persistenceError('data_integrity', 'Registry request disappeared while locked');
  }
  const initial = decodeRequestRow(initialRequest);
  if (initial.trustDomain !== observed.trustDomain) {
    throw persistenceError('data_integrity', 'Registry request trust domain changed');
  }

  let state: RegistryPostCasReconciliationState['state'];
  if (initial.status === 'running') {
    if (fence === null) {
      throw persistenceError(
        'state_conflict',
        'Registry request is not finalized',
      );
    }
    await requireLiveFence(transaction, fence);
    state = 'ready_for_finalize';
  } else if (initial.status === 'succeeded') {
    state = 'already_finalized';
  } else {
    throw persistenceError(
      'state_conflict',
      'Registry request is not reconcilable after pointer publication',
    );
  }

  const snapshotRow = await readSnapshotByRequestRow(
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
      && snapshot.status !== 'current'
      && snapshot.status !== 'superseded'
    )
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry snapshot state does not match its reconciliation phase',
    );
  }

  const headRow = await readHeadRow(transaction, initial.environment, true);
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
  } else if (
    snapshot.status === 'current'
    && head?.snapshotId !== snapshot.snapshotId
  ) {
    throw persistenceError(
      'data_integrity',
      'Finalized Registry snapshot is not the current head',
    );
  }

  const previousRow = snapshot.previousSnapshotId === null
    ? null
    : await readSnapshotRow(transaction, snapshot.previousSnapshotId, true);
  if (snapshot.previousSnapshotId !== null && previousRow === null) {
    throw persistenceError('data_integrity', 'Registry previous snapshot is missing');
  }
  const indexObjectRow = await readObjectRow(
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
    const [documentRow] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, initial.environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        eq(workshopRegistryObjects.plannedReleaseId, initial.plannedReleaseId),
      ))
      .limit(1)
      .for('update');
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
}

export async function readPostCasReconciliationState(
  transaction: WorkshopDatabaseTransaction,
  fence: RegistryPublicationFence,
): Promise<RegistryPostCasReconciliationState> {
  return readReconciliationState(transaction, { kind: 'fenced', fence });
}

export async function readFinalizedPostCasReconciliationState(
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
): Promise<RegistryPostCasReconciliationState & Readonly<{
  state: 'already_finalized';
}>> {
  const state = await readReconciliationState(transaction, {
    kind: 'finalized',
    requestId,
  });
  if (state.state !== 'already_finalized') {
    throw persistenceError('state_conflict', 'Registry request is not finalized');
  }
  return Object.freeze({ ...state, state: 'already_finalized' as const });
}

function assertExactReleaseVisibility(
  row: RegistryStateRow,
  state: RegistryPostCasReconciliationState,
): void {
  const request = state.request;
  const document = state.releaseDocumentObject;
  if (
    request.kind !== 'release_published'
    || request.packageRecordId === null
    || request.plannedReleaseId === null
    || document === null
    || row.releaseId !== request.plannedReleaseId
    || row.packageRecordId !== request.packageRecordId
    || row.releaseDocumentObjectId !== document.objectId
    || row.firstVisibleSnapshotId !== state.snapshot.snapshotId
    || row.firstVisibleGeneration?.toString() !== state.snapshot.generation
    || row.firstVisibleAt === null
  ) {
    throw persistenceError(
      'data_integrity',
      'Registry PackageRelease visibility does not match its publication facts',
    );
  }
}

async function requireExactReleaseVisibility(
  transaction: WorkshopDatabaseTransaction,
  state: RegistryPostCasReconciliationState,
): Promise<void> {
  if (state.request.kind !== 'release_published') return;
  const releaseId = state.request.plannedReleaseId;
  if (releaseId === null) {
    throw persistenceError('data_integrity', 'Registry release request has no release identity');
  }
  const [row] = await transaction.select()
    .from(workshopPackageReleaseRegistryStates)
    .where(eq(workshopPackageReleaseRegistryStates.releaseId, releaseId))
    .limit(1)
    .for('update');
  if (row === undefined) {
    throw persistenceError(
      'data_integrity',
      'Registry PackageRelease visibility is missing after finalization',
    );
  }
  assertExactReleaseVisibility(row, state);
}

export async function finalizePostCas(
  transaction: WorkshopDatabaseTransaction,
  inputValue: FinalizeRegistryPostCasInput,
): Promise<FinalizeRegistryPostCasResult> {
  const input = parseInput(finalizePostCasInputSchema, inputValue);
  const state = await readPostCasReconciliationState(transaction, input.fence);
  if (state.snapshot.snapshotId !== input.snapshotId) {
    throw persistenceError(
      'state_conflict',
      'Registry CAS result does not identify the request snapshot',
    );
  }

  if (state.state === 'already_finalized') {
    if (
      state.snapshot.currentEtag !== input.currentEtag
      || state.head?.currentEtag !== input.currentEtag
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry request was finalized with a different pointer identity',
      );
    }
    await requireExactReleaseVisibility(transaction, state);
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
    const previousCurrentEtag = state.expectedPreviousSnapshot.currentEtag;
    if (previousCurrentEtag === null) {
      throw persistenceError(
        'data_integrity',
        'Registry previous current snapshot has no pointer identity',
      );
    }
    const [superseded] = await transaction.update(workshopRegistrySnapshots).set({
      status: 'superseded',
      supersededAt: sql`statement_timestamp()`,
      updatedAt: nextSnapshotUpdatedAt,
    }).where(and(
      eq(
        workshopRegistrySnapshots.snapshotId,
        state.expectedPreviousSnapshot.snapshotId,
      ),
      eq(workshopRegistrySnapshots.status, 'current'),
      eq(
        workshopRegistrySnapshots.currentEtag,
        previousCurrentEtag,
      ),
    )).returning({ snapshotId: workshopRegistrySnapshots.snapshotId });
    if (superseded === undefined) {
      throw persistenceError(
        'state_conflict',
        'Registry previous snapshot supersession lost its CAS lineage',
      );
    }
  }

  const [current] = await transaction.update(workshopRegistrySnapshots).set({
    status: 'current',
    currentEtag: input.currentEtag,
    pointerSwitchedAt: sql`statement_timestamp()`,
    publishedAt: sql`statement_timestamp()`,
    updatedAt: nextSnapshotUpdatedAt,
  }).where(and(
    eq(workshopRegistrySnapshots.snapshotId, snapshot.snapshotId),
    eq(workshopRegistrySnapshots.status, 'ready'),
  )).returning();
  if (current === undefined) {
    throw persistenceError('state_conflict', 'Registry current snapshot transition was lost');
  }
  const currentSnapshot = decodeSnapshotRow(current);
  const descriptorHash = currentSnapshot.descriptorHash;
  if (descriptorHash === null) {
    throw persistenceError(
      'data_integrity',
      'Current Registry snapshot has no descriptor hash',
    );
  }

  if (state.head === null) {
    const [head] = await transaction.insert(workshopRegistryHeads).values({
      trustDomain: currentSnapshot.trustDomain,
      environment: currentSnapshot.environment,
      snapshotId: currentSnapshot.snapshotId,
      generation: BigInt(currentSnapshot.generation),
      indexPathname: currentSnapshot.indexPathname,
      indexSha256: currentSnapshot.indexSha256,
      descriptorHash,
      currentEtag: input.currentEtag,
      revision: 0,
    }).returning({ snapshotId: workshopRegistryHeads.snapshotId });
    if (head === undefined) {
      throw persistenceError('state_conflict', 'Registry bootstrap head was not created');
    }
  } else {
    const [head] = await transaction.update(workshopRegistryHeads).set({
      snapshotId: currentSnapshot.snapshotId,
      generation: BigInt(currentSnapshot.generation),
      indexPathname: currentSnapshot.indexPathname,
      indexSha256: currentSnapshot.indexSha256,
      descriptorHash,
      currentEtag: input.currentEtag,
      revision: sql`${workshopRegistryHeads.revision} + 1`,
      updatedAt: nextHeadUpdatedAt,
    }).where(and(
      eq(workshopRegistryHeads.trustDomain, state.head.trustDomain),
      eq(workshopRegistryHeads.snapshotId, state.head.snapshotId),
      eq(workshopRegistryHeads.currentEtag, state.head.currentEtag),
      eq(workshopRegistryHeads.revision, state.head.revision),
    )).returning({ snapshotId: workshopRegistryHeads.snapshotId });
    if (head === undefined) {
      throw persistenceError('state_conflict', 'Registry head CAS transition was lost');
    }
  }

  const finalizedState: RegistryPostCasReconciliationState = Object.freeze({
    ...state,
    snapshot: currentSnapshot,
  });
  if (state.request.kind === 'release_published') {
    const releaseId = state.request.plannedReleaseId;
    const packageRecordId = state.request.packageRecordId;
    const document = state.releaseDocumentObject;
    if (releaseId === null || packageRecordId === null || document === null) {
      throw persistenceError('data_integrity', 'Registry release visibility facts are incomplete');
    }
    await transaction.insert(workshopPackageReleaseRegistryStates).values({
      releaseId,
      packageRecordId,
      releaseDocumentObjectId: document.objectId,
      firstVisibleSnapshotId: currentSnapshot.snapshotId,
      firstVisibleGeneration: BigInt(currentSnapshot.generation),
      firstVisibleAt: sql`statement_timestamp()`,
    }).onConflictDoNothing();
    const [visibility] = await transaction.select()
      .from(workshopPackageReleaseRegistryStates)
      .where(eq(workshopPackageReleaseRegistryStates.releaseId, releaseId))
      .limit(1)
      .for('update');
    if (visibility === undefined) {
      throw persistenceError('state_conflict', 'Registry release visibility was not created');
    }
    assertExactReleaseVisibility(visibility, finalizedState);
  }

  const [completed] = await transaction.update(workshopRegistryPublicationRequests).set({
    status: 'succeeded',
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    completedAt: sql`statement_timestamp()`,
    updatedAt: nextUpdatedAt,
  }).where(and(
    eq(workshopRegistryPublicationRequests.requestId, state.request.requestId),
    eq(workshopRegistryPublicationRequests.status, 'running'),
    eq(workshopRegistryPublicationRequests.claimToken, input.fence.claimToken),
  )).returning({ requestId: workshopRegistryPublicationRequests.requestId });
  if (completed === undefined) {
    throw persistenceError('fence_lost', 'Registry request completion lost its fence');
  }

  return Object.freeze({ changed: true, generation: currentSnapshot.generation });
}
