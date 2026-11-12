import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  lte,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';

import {
  registryAvailablePackageSchemaV5,
} from '@daoyuan/domain/registry/snapshot';
import type {
  RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain/snapshot-publication';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  workshopPackageReleaseLineage,
  workshopPackageReleases,
  workshopPackages,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createDrizzleRegistryAvailabilityAuthorityPersistence } from './drizzle-governance-producer';
import { readReleasePackageProjection } from './drizzle-persistence-metadata';
import {
  acquireWriterLock,
  assertExactReleaseDocument,
  assertExactRequestReplay,
  assertSourceChangedAtMatchesSource,
  asClaimedRequest,
  asNonterminalReleaseRequest,
  canonicalEqual,
  claimInputSchema,
  decodeObjectRow,
  decodeHeadRow,
  decodeRequestRow,
  ensureExactEnvironment,
  fenceSchema,
  nextUpdatedAt,
  nonterminalReleaseReadInputSchema,
  normalizeSource,
  parseInput,
  persistenceError,
  prepareInputSchema,
  readRequestByIdempotencyKeyRow,
  readHeadRow,
  readRequestRow,
  releasePackageRelationIds,
  renewInputSchema,
  sourceLineage,
  sourcePackageId,
  storeIdentity,
  type RequestRow,
} from './drizzle-persistence-records';
import {
  type ClaimRegistryPublicationRequestInput,
  type ClaimRegistryPublicationRequestResult,
  type LockNonterminalRegistryReleaseRequestInput,
  type LockNonterminalRegistryReleaseRequestResult,
  type PrepareRegistryPublicationRequestInput,
  type PrepareRegistryPublicationRequestResult,
  type RegistryPublicationFence,
  type RegistryPublicationObjectRead,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
} from './persistence';

function claimLeaseExpiration(leaseSeconds: number) {
  return sql`statement_timestamp()
    + (${leaseSeconds} * interval '1 second')`;
}

function refreshedClaimLeaseExpiration(leaseSeconds: number) {
  return sql`greatest(
    ${claimLeaseExpiration(leaseSeconds)},
    ${workshopRegistryPublicationRequests.leaseExpiresAt} + interval '1 microsecond'
  )`;
}

export async function requireLiveFence(
  transaction: WorkshopDatabaseTransaction,
  fenceInput: RegistryPublicationFence,
): Promise<RequestRow> {
  const fence = parseInput(fenceSchema, fenceInput);
  const row = await readRequestRow(transaction, fence.requestId, true);
  if (row === null) {
    throw persistenceError('not_found', 'Registry publication request was not found');
  }
  const [lease] = await transaction.select({
    live: sql<boolean>`${row.leaseExpiresAt} > statement_timestamp()`,
  }).from(workshopRegistryPublicationRequests).where(
    eq(workshopRegistryPublicationRequests.requestId, row.requestId),
  ).limit(1);
  if (
    row.status !== 'running'
    || row.claimToken !== fence.claimToken
    || !lease?.live
  ) {
    throw persistenceError('fence_lost', 'Registry publication claim is no longer live');
  }
  return row;
}

export async function readReleaseDocumentObject(
  transaction: WorkshopDatabaseTransaction,
  fence: RegistryPublicationFence,
): Promise<RegistryPublicationObjectRead> {
  const request = decodeRequestRow(await requireLiveFence(transaction, fence));
  if (
    request.kind !== 'release_published'
    || request.source.kind !== 'release_published'
    || request.releasePublicationId === null
    || request.plannedReleaseId === null
  ) {
    throw persistenceError(
      'state_conflict',
      'Registry request does not own a ReleaseDocument object',
    );
  }
  const rows = await transaction.select().from(workshopRegistryObjects).where(and(
    eq(workshopRegistryObjects.environment, request.environment),
    eq(workshopRegistryObjects.trustDomain, request.trustDomain),
    eq(workshopRegistryObjects.kind, 'release_document'),
    eq(
      workshopRegistryObjects.releasePublicationId,
      request.releasePublicationId,
    ),
    eq(workshopRegistryObjects.plannedReleaseId, request.plannedReleaseId),
  )).limit(2).for('update');
  if (rows.length === 0) {
    throw persistenceError(
      'data_integrity',
      'Registry request ReleaseDocument object is missing',
    );
  }
  if (rows.length !== 1) {
    throw persistenceError(
      'data_integrity',
      'Registry request owns multiple ReleaseDocument objects',
    );
  }
  const object = decodeObjectRow(rows[0]!);
  assertExactReleaseDocument(object, request.source, request.environment);
  return object;
}

async function lockRequestSourcePackages(
  transaction: WorkshopDatabaseTransaction,
  source: RegistrySnapshotPublicationSourceReadData,
  packageRecordId: string | null,
  relatedPackageRecordsInput: Readonly<Record<string, string>> | undefined,
): Promise<boolean> {
  const relatedPackageRecords = relatedPackageRecordsInput ?? {};
  const relatedEntries = Object.entries(relatedPackageRecords)
    .sort(([left], [right]) => compareBinaryText(left, right));
  const expectedRelationIds = releasePackageRelationIds(source);
  const expectedSourcePackageId = sourcePackageId(source);
  if (
    relatedEntries.length !== expectedRelationIds.length
    || relatedEntries.some(([packageId], index) => packageId !== expectedRelationIds[index])
    || new Set(relatedEntries.map(([, recordId]) => recordId)).size
      !== relatedEntries.length
    || relatedEntries.some(([packageId, recordId]) => (
      packageId === expectedSourcePackageId || recordId === packageRecordId
    ))
    || (source.kind !== 'release_published' && relatedEntries.length !== 0)
  ) {
    throw persistenceError(
      'invalid_input',
      'Registry request package relation locks do not match its frozen source',
    );
  }

  const packageRecordIds = [...new Set([
    ...(packageRecordId === null ? [] : [packageRecordId]),
    ...relatedEntries.map(([, recordId]) => recordId),
  ])].sort(compareBinaryText);
  if (packageRecordIds.length === 0) return true;

  const rows = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(inArray(
    workshopPackages.packageRecordId,
    packageRecordIds,
  )).orderBy(asc(workshopPackages.packageRecordId)).for('update');
  const byRecordId = new Map(rows.map((row) => [row.packageRecordId, row]));
  return !(
    rows.length !== packageRecordIds.length
    || (packageRecordId !== null && (
      expectedSourcePackageId === null
      || byRecordId.get(packageRecordId)?.packageId !== expectedSourcePackageId
    ))
    || relatedEntries.some(([packageId, recordId]) => (
      byRecordId.get(recordId)?.packageId !== packageId
    ))
    || (source.kind === 'release_published' && rows.some(({ deletedAt }) => (
      deletedAt !== null
    )))
  );
}

async function readExactPreparedRequest(
  transaction: WorkshopDatabaseTransaction,
  input: z.output<typeof prepareInputSchema>,
  normalized: ReturnType<typeof normalizeSource>,
  lineage: ReturnType<typeof sourceLineage>,
): Promise<PrepareRegistryPublicationRequestResult | null> {
  const requestRow = await readRequestByIdempotencyKeyRow(
    transaction,
    input.environment,
    input.idempotencyKey,
  );
  if (requestRow === null) return null;
  const request = decodeRequestRow(requestRow);
  assertExactRequestReplay(request, {
    environment: input.environment,
    trustDomain: input.trustDomain,
    idempotencyKey: input.idempotencyKey,
    sourceChangedAt: input.sourceChangedAt,
    source: normalized.source,
    lineage,
  });

  let releaseDocumentObject: RegistryPublicationObjectRead | null = null;
  if (normalized.source.kind === 'release_published') {
    const [objectRow] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, input.environment),
        eq(workshopRegistryObjects.plannedReleaseId, normalized.source.plannedReleaseId),
        eq(workshopRegistryObjects.kind, 'release_document'),
      ))
      .limit(1);
    if (objectRow === undefined) {
      throw persistenceError(
        'object_conflict',
        'Registry ReleaseDocument ledger is missing for an exact request replay',
      );
    }
    releaseDocumentObject = decodeObjectRow(objectRow);
    assertExactReleaseDocument(
      releaseDocumentObject,
      normalized.source,
      input.environment,
    );
  }
  return Object.freeze({
    changed: false,
    request,
    releaseDocumentObject,
  });
}

export async function lockNonterminalReleaseRequest(
  transaction: WorkshopDatabaseTransaction,
  inputValue: LockNonterminalRegistryReleaseRequestInput,
): Promise<LockNonterminalRegistryReleaseRequestResult> {
  const input = parseInput(nonterminalReleaseReadInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  await acquireWriterLock(transaction, input.trustDomain);

  const rows = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      eq(workshopRegistryPublicationRequests.kind, 'release_published'),
      eq(
        workshopRegistryPublicationRequests.releasePublicationId,
        input.releasePublicationId,
      ),
      inArray(workshopRegistryPublicationRequests.status, ['pending', 'running']),
    ))
    .orderBy(
      asc(workshopRegistryPublicationRequests.queueOrdinal),
      asc(workshopRegistryPublicationRequests.requestId),
    )
    .limit(2)
    .for('update');
  if (rows.length === 0) return Object.freeze({ status: 'none' });
  if (rows.length > 1) {
    return Object.freeze({
      status: 'reconciliation_required',
      requestIds: Object.freeze(rows.map(({ requestId }) => requestId)),
    });
  }
  return Object.freeze({
    status: 'found',
    request: asNonterminalReleaseRequest(decodeRequestRow(rows[0]!)),
  });
}

export async function prepareRequest(
  transaction: WorkshopDatabaseTransaction,
  inputValue: PrepareRegistryPublicationRequestInput,
  publication: RegistryPublicationPersistence<WorkshopDatabaseTransaction>,
): Promise<PrepareRegistryPublicationRequestResult> {
  const input = parseInput(prepareInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  const normalized = normalizeSource(input.sourceEnvelope);
  assertSourceChangedAtMatchesSource(
    input.sourceChangedAt,
    normalized.source,
    'invalid_input',
  );
  const lineage = sourceLineage(normalized.source, input.packageRecordId);

  if (
    (normalized.source.kind === 'release_published')
    !== (input.releaseDocumentObjectId !== null
      && input.releaseDocumentObjectId !== undefined)
  ) {
    throw persistenceError(
      'invalid_input',
      'Registry ReleaseDocument candidate must match a release publication source',
    );
  }

  const replay = await readExactPreparedRequest(
    transaction,
    input,
    normalized,
    lineage,
  );
  if (replay !== null) return replay;

  const authority = createDrizzleRegistryAvailabilityAuthorityPersistence(
    input.environment,
    publication,
  );
  if (normalized.source.kind === 'release_published') {
    const source = normalized.source;
    const current = await readReleasePackageProjection(
      transaction,
      {
        packageRecordId: source.package.packageRecordId,
        environment: input.environment,
      },
      publication,
    );
    if (current === null || current.availability !== 'available') {
      throw persistenceError(
        'state_conflict',
        'Registry release package authority is not currently available',
      );
    }
    const currentPackage = {
      packageRecordId: current.packageRecordId,
      packageId: current.packageId,
      type: current.type,
      publisher: current.publisher,
    };
    const normalizedTarget = registryAvailablePackageSchemaV5.parse(
      source.targetPackage,
    );
    const normalizedRelease = normalizedTarget.releases.find(
      ({ version }) => version === source.release.version,
    );
    if (normalizedRelease === undefined) {
      throw persistenceError(
        'data_integrity',
        'Registry release target does not contain its frozen release',
      );
    }
    const currentTarget = registryAvailablePackageSchemaV5.parse({
      packageId: current.packageId,
      type: current.type,
      availability: 'available',
      publisher: current.publisher,
      releases: [normalizedRelease, ...current.releases],
    });
    if (
      !canonicalEqual(source.package, currentPackage)
      || !canonicalEqual(
        source.publisherAuthority,
        current.publisherAuthority,
      )
      || !canonicalEqual(normalizedTarget, currentTarget)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry release target does not match current publisher and package authority',
      );
    }
  }
  if (normalized.source.kind === 'publisher_profile_changed') {
    const current = await authority.readCurrentPublisherProfileTarget(
      transaction,
      normalized.source.publisherId,
    );
    if (
      current === null
      || current.sourceChangedAt !== input.sourceChangedAt
      || !canonicalEqual(current.source, normalized.source)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry publisher profile source does not match current authority',
      );
    }
  }
  if (
    normalized.source.kind === 'package_withdrawn'
    || normalized.source.kind === 'package_restored'
  ) {
    const current = await authority.readCurrentPackageAvailabilityTarget(
      transaction,
      normalized.source.packageRecordId,
    );
    if (
      current.sourceChangedAt !== input.sourceChangedAt
      || !canonicalEqual(current.source, normalized.source)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry package availability source does not match current authority',
      );
    }
  }
  if (
    normalized.source.kind === 'release_yanked'
    || normalized.source.kind === 'release_restored'
  ) {
    if (input.packageRecordId === undefined || input.packageRecordId === null) {
      throw persistenceError(
        'invalid_input',
        'Registry release availability source requires its package record',
      );
    }
    const current = await authority.readCurrentReleaseAvailabilityTarget(
      transaction,
      {
        packageRecordId: input.packageRecordId,
        releaseId: normalized.source.releaseId,
      },
    );
    if (
      current.sourceChangedAt !== input.sourceChangedAt
      || !canonicalEqual(current.source, normalized.source)
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry release availability source does not match current authority',
      );
    }
  }

  const packageFactsMatch = await lockRequestSourcePackages(
    transaction,
    normalized.source,
    lineage.packageRecordId,
    input.relatedPackageRecords,
  );

  // Producers enter through their owning package/profile locks first, then
  // serialize the durable enqueue with the same Registry writer lock used by
  // claims. A claim therefore cannot overtake an earlier uncommitted request.
  await acquireWriterLock(transaction, input.trustDomain);

  const lockedReplay = await readExactPreparedRequest(
    transaction,
    input,
    normalized,
    lineage,
  );
  if (lockedReplay !== null) return lockedReplay;
  if (!packageFactsMatch) {
    throw persistenceError(
      'state_conflict',
      'Registry request package facts do not match its frozen source',
    );
  }

  if (input.expectedHeadDescriptorHash !== undefined) {
    const [queuedBeforeMaintenance] = await transaction.select({
      requestId: workshopRegistryPublicationRequests.requestId,
    }).from(workshopRegistryPublicationRequests).where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      normalized.source.kind === 'snapshot_renewal'
        ? eq(workshopRegistryPublicationRequests.status, 'running')
        : inArray(workshopRegistryPublicationRequests.status, ['pending', 'running']),
    )).orderBy(
      asc(workshopRegistryPublicationRequests.queueOrdinal),
      asc(workshopRegistryPublicationRequests.requestId),
    ).limit(1).for('update');
    if (queuedBeforeMaintenance !== undefined) {
      throw persistenceError(
        'state_conflict',
        normalized.source.kind === 'snapshot_renewal'
          ? 'Registry renewal cannot overtake an active writer'
          : 'Registry maintenance requires an empty serialized publication queue',
      );
    }
    const maintenanceHeadRow = await readHeadRow(
      transaction,
      input.environment,
      true,
    );
    const maintenanceHead = maintenanceHeadRow === null
      ? undefined
      : decodeHeadRow(maintenanceHeadRow);
    if (
      input.expectedHeadDescriptorHash === null
        ? maintenanceHead !== undefined
        : maintenanceHead?.descriptorHash !== input.expectedHeadDescriptorHash
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry maintenance base changed before its request was prepared',
      );
    }
    if (
      normalized.source.kind === 'snapshot_renewal'
      && maintenanceHead !== undefined
    ) {
      const [maintenanceSnapshot] = await transaction.select({
        indexSha256: workshopRegistryObjects.canonicalSha256,
        indexByteLength: workshopRegistryObjects.canonicalByteLength,
        status: workshopRegistrySnapshots.status,
      }).from(workshopRegistrySnapshots).innerJoin(workshopRegistryObjects, and(
        eq(workshopRegistryObjects.objectId, workshopRegistrySnapshots.indexObjectId),
        eq(workshopRegistryObjects.environment, workshopRegistrySnapshots.environment),
      )).where(
        eq(workshopRegistrySnapshots.snapshotId, maintenanceHead.snapshotId),
      ).limit(1).for('share', { of: workshopRegistrySnapshots });
      if (
        maintenanceSnapshot?.status !== 'published'
        || maintenanceSnapshot.indexSha256 !== normalized.source.indexIdentity.sha256
        || maintenanceSnapshot.indexByteLength
          !== normalized.source.indexIdentity.byteLength
      ) {
        throw persistenceError(
          'state_conflict',
          'Registry renewal source does not match the current durable head',
        );
      }
    }
  }

  if (
    normalized.source.kind === 'release_yanked'
    || normalized.source.kind === 'release_restored'
  ) {
    const [lockedRelease] = await transaction.select({
      releaseId: workshopPackageReleases.releaseId,
    }).from(workshopPackageReleases).where(and(
      eq(workshopPackageReleases.releaseId, normalized.source.releaseId),
      eq(workshopPackageReleases.packageRecordId, lineage.packageRecordId!),
    )).limit(1).for('share');
    const [release] = lockedRelease
      ? await transaction.select().from(workshopPackageReleaseLineage).where(eq(
          workshopPackageReleaseLineage.releaseId,
          lockedRelease.releaseId,
        ))
      : [];
    if (
      release === undefined
      || release.packageId !== normalized.source.packageId
      || release.version !== normalized.source.version
      || release.availabilityRevision !== normalized.source.availabilityRevision
      || release.availabilityUpdatedAt.toISOString()
        !== new Date(input.sourceChangedAt).toISOString()
      || (normalized.source.kind === 'release_yanked') !== (release.yankedAt !== null)
      || (
        normalized.source.kind === 'release_restored'
        && normalized.source.artifactPathname !== release.artifactPathname
      )
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry release availability source does not match current release facts',
      );
    }
  }

  if (
    normalized.source.kind === 'package_withdrawn'
    || normalized.source.kind === 'package_restored'
  ) {
    const [pkg] = await transaction.select({
      packageId: workshopPackages.packageId,
      deletedAt: workshopPackages.deletedAt,
      availabilityRevision: workshopPackages.availabilityRevision,
      availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
    }).from(workshopPackages).where(eq(
      workshopPackages.packageRecordId,
      normalized.source.packageRecordId,
    )).limit(1).for('share');
    const withdrawn = normalized.source.kind === 'package_withdrawn';
    if (
      pkg === undefined
      || pkg.packageId !== normalized.source.package.packageId
      || pkg.availabilityRevision !== normalized.source.availabilityRevision
      || pkg.availabilityUpdatedAt.toISOString()
        !== normalized.source.availabilityUpdatedAt
      || pkg.availabilityUpdatedAt.toISOString()
        !== new Date(input.sourceChangedAt).toISOString()
      || withdrawn !== (pkg.deletedAt !== null)
      || withdrawn !== (normalized.source.package.availability === 'withdrawn')
    ) {
      throw persistenceError(
        'state_conflict',
        'Registry package availability source does not match current package facts',
      );
    }
  }

  const insertedRequests = await transaction.insert(workshopRegistryPublicationRequests)
    .values({
      requestId: input.requestId,
      environment: input.environment,
      trustDomain: input.trustDomain,
      kind: normalized.source.kind,
      idempotencyKey: input.idempotencyKey,
      packageRecordId: lineage.packageRecordId,
      releaseId: lineage.releaseId,
      releasePublicationId: lineage.releasePublicationId,
      plannedReleaseId: lineage.plannedReleaseId,
      sourceAvailabilityRevision: lineage.sourceAvailabilityRevision,
      sourceChangedAt: new Date(input.sourceChangedAt),
      sourceEnvelope: normalized.envelope,
      sourceHash: normalized.hash,
      // This INSERT executes only after acquireWriterLock above, so the
      // sequence value is the linearized queue order rather than transaction
      // start time.
      queueOrdinal: sql`nextval('workshop_registry_queue_ordinal_seq')`,
    })
    .onConflictDoNothing()
    .returning({ requestId: workshopRegistryPublicationRequests.requestId });

  const [requestRow] = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.idempotencyKey, input.idempotencyKey),
    ))
    .limit(1);
  if (requestRow === undefined) {
    throw persistenceError(
      'state_conflict',
      'Registry request candidate conflicts with another stored identity',
    );
  }
  const request = decodeRequestRow(requestRow);
  assertExactRequestReplay(request, {
    environment: input.environment,
    trustDomain: input.trustDomain,
    idempotencyKey: input.idempotencyKey,
    sourceChangedAt: input.sourceChangedAt,
    source: normalized.source,
    lineage,
  });

  let releaseDocumentObject: RegistryPublicationObjectRead | null = null;
  let objectChanged = false;
  if (normalized.source.kind === 'release_published') {
    const locator = normalized.source.release.releaseDocument;
    const insertedObjects = await transaction.insert(workshopRegistryObjects).values({
      objectId: input.releaseDocumentObjectId!,
      environment: input.environment,
      trustDomain: input.trustDomain,
      storeIdentity: storeIdentity(input.environment),
      kind: 'release_document',
      releasePublicationId: normalized.source.releasePublicationId,
      plannedReleaseId: normalized.source.plannedReleaseId,
      pathname: locator.pathname,
      canonicalSha256: locator.sha256,
      canonicalByteLength: locator.byteLength,
      representationSha256: locator.sha256,
      representationByteLength: locator.byteLength,
      mediaType: 'application/json',
      contentEncoding: null,
    }).onConflictDoNothing().returning({ objectId: workshopRegistryObjects.objectId });
    objectChanged = insertedObjects.length === 1;

    const [objectRow] = await transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, input.environment),
        eq(workshopRegistryObjects.plannedReleaseId, normalized.source.plannedReleaseId),
        eq(workshopRegistryObjects.kind, 'release_document'),
      ))
      .limit(1);
    if (objectRow === undefined) {
      throw persistenceError(
        'object_conflict',
        'Registry ReleaseDocument candidate conflicts with another stored identity',
      );
    }
    releaseDocumentObject = decodeObjectRow(objectRow);
    assertExactReleaseDocument(
      releaseDocumentObject,
      normalized.source,
      input.environment,
    );
  }

  return Object.freeze({
    changed: insertedRequests.length === 1 || objectChanged,
    request,
    releaseDocumentObject,
  });
}

export async function claimNextRequest(
  transaction: WorkshopDatabaseTransaction,
  inputValue: ClaimRegistryPublicationRequestInput,
): Promise<ClaimRegistryPublicationRequestResult> {
  const input = parseInput(claimInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  await acquireWriterLock(transaction, input.trustDomain);

  const [running] = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      eq(workshopRegistryPublicationRequests.status, 'running'),
    ))
    .limit(1)
    .for('update');

  if (running !== undefined) {
    const [expired] = await transaction.select({
      expired: sql<boolean>`${running.leaseExpiresAt} <= statement_timestamp()`,
    }).from(workshopRegistryPublicationRequests).where(
      eq(workshopRegistryPublicationRequests.requestId, running.requestId),
    ).limit(1);
    const sameExpectedRequest = input.claimScope === 'metadata'
      || input.expectedRequestId === running.requestId;
    const sameClaim = running.claimToken === input.claimToken
      && running.claimedBy === input.claimedBy;
    const releaseWorkflowOwnsHead = input.claimScope === 'metadata'
      && running.kind === 'release_published';
    if (
      input.claimScope === 'renewal'
      && input.expectedRequestId === running.requestId
      && running.kind !== 'snapshot_renewal'
    ) {
      throw persistenceError(
        'data_integrity',
        'Registry renewal claim does not target a descriptor renewal',
      );
    }
    if (
      input.claimScope === 'release'
      && !sameExpectedRequest
      && running.kind === 'release_published'
    ) {
      const expectedRow = await readRequestRow(
        transaction,
        input.expectedRequestId,
        true,
      );
      if (
        expectedRow !== null
        && expectedRow.kind === 'release_published'
        && (
          expectedRow.status === 'pending'
          || expectedRow.status === 'running'
        )
        && expectedRow.releasePublicationId !== null
        && expectedRow.releasePublicationId === running.releasePublicationId
      ) {
        return Object.freeze({
          status: 'reconciliation_required',
          requestId: running.requestId,
          expectedRequestId: input.expectedRequestId,
          kind: 'release_published',
          requestStatus: 'running',
          leaseExpiresAt: running.leaseExpiresAt!.toISOString(),
        });
      }
    }
    if (!sameExpectedRequest || releaseWorkflowOwnsHead) {
      return Object.freeze({
        status: 'busy',
        requestId: running.requestId,
        kind: running.kind,
        requestStatus: 'running',
        leaseExpiresAt: running.leaseExpiresAt!.toISOString(),
      });
    }
    if (sameClaim) {
      const [resumed] = await transaction.update(workshopRegistryPublicationRequests)
        .set({
          leaseExpiresAt: refreshedClaimLeaseExpiration(input.leaseSeconds),
          updatedAt: nextUpdatedAt,
        })
        .where(and(
          eq(workshopRegistryPublicationRequests.requestId, running.requestId),
          eq(workshopRegistryPublicationRequests.status, 'running'),
          eq(workshopRegistryPublicationRequests.claimToken, input.claimToken),
        ))
        .returning();
      if (resumed === undefined) {
        throw persistenceError('fence_lost', 'Registry publication resume lost its fence');
      }
      return Object.freeze({
        status: 'claimed',
        claim: Object.freeze({
          recovery: 'resumed',
          request: asClaimedRequest(decodeRequestRow(resumed)),
        }),
      });
    }
    if (!expired?.expired) {
      return Object.freeze({
        status: 'busy',
        requestId: running.requestId,
        kind: running.kind,
        requestStatus: 'running',
        leaseExpiresAt: running.leaseExpiresAt!.toISOString(),
      });
    }
    const [takenOver] = await transaction.update(workshopRegistryPublicationRequests)
      .set({
        attemptCount: sql`${workshopRegistryPublicationRequests.attemptCount} + 1`,
        claimToken: input.claimToken,
        claimedBy: input.claimedBy,
        leaseExpiresAt: claimLeaseExpiration(input.leaseSeconds),
        updatedAt: nextUpdatedAt,
      })
      .where(and(
        eq(workshopRegistryPublicationRequests.requestId, running.requestId),
        eq(workshopRegistryPublicationRequests.status, 'running'),
        lte(
          workshopRegistryPublicationRequests.leaseExpiresAt,
          sql`statement_timestamp()`,
        ),
      ))
      .returning();
    if (takenOver === undefined) {
      throw persistenceError('fence_lost', 'Registry publication takeover lost its fence');
    }
    const request = asClaimedRequest(decodeRequestRow(takenOver));
    return Object.freeze({
      status: 'claimed',
      claim: Object.freeze({ recovery: 'taken_over', request }),
    });
  }

  if (input.claimScope === 'renewal') {
    const expectedRow = await readRequestRow(
      transaction,
      input.expectedRequestId,
      true,
    );
    if (
      expectedRow === null
      || expectedRow.status === 'failed'
      || expectedRow.status === 'succeeded'
    ) {
      return Object.freeze({ status: 'empty' });
    }
    if (
      expectedRow.environment !== input.environment
      || expectedRow.trustDomain !== input.trustDomain
      || expectedRow.kind !== 'snapshot_renewal'
      || expectedRow.status !== 'pending'
    ) {
      throw persistenceError(
        'data_integrity',
        'Registry renewal claim target is inconsistent',
      );
    }
    const [claimed] = await transaction.update(workshopRegistryPublicationRequests)
      .set({
        status: 'running',
        allocatedGeneration: sql`nextval('workshop_registry_generation_seq')`,
        attemptCount: sql`${workshopRegistryPublicationRequests.attemptCount} + 1`,
        claimToken: input.claimToken,
        claimedBy: input.claimedBy,
        leaseExpiresAt: claimLeaseExpiration(input.leaseSeconds),
        updatedAt: nextUpdatedAt,
      })
      .where(and(
        eq(workshopRegistryPublicationRequests.requestId, expectedRow.requestId),
        eq(workshopRegistryPublicationRequests.status, 'pending'),
      ))
      .returning();
    if (claimed === undefined) {
      throw persistenceError('state_conflict', 'Registry renewal claim was lost');
    }
    return Object.freeze({
      status: 'claimed',
      claim: Object.freeze({
        recovery: 'new',
        request: asClaimedRequest(decodeRequestRow(claimed)),
      }),
    });
  }

  // Failed and succeeded requests are terminal queue history. A retry is a
  // new durable request with its own idempotency key; terminal history must
  // never become a poison pill that starves a later incarnation or mutation.
  const [pending] = await transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
      eq(workshopRegistryPublicationRequests.status, 'pending'),
    ))
    .orderBy(
      asc(workshopRegistryPublicationRequests.queueOrdinal),
      asc(workshopRegistryPublicationRequests.requestId),
    )
    .limit(1)
    .for('update');
  if (pending === undefined) return Object.freeze({ status: 'empty' });
  if (
    input.claimScope === 'release'
    && input.expectedRequestId !== pending.requestId
    && pending.kind === 'release_published'
  ) {
    const expectedRow = await readRequestRow(
      transaction,
      input.expectedRequestId,
      true,
    );
    if (
      expectedRow !== null
      && expectedRow.kind === 'release_published'
      && (
        expectedRow.status === 'pending'
        || expectedRow.status === 'running'
      )
      && expectedRow.releasePublicationId !== null
      && expectedRow.releasePublicationId === pending.releasePublicationId
    ) {
      return Object.freeze({
        status: 'reconciliation_required',
        requestId: pending.requestId,
        expectedRequestId: input.expectedRequestId,
        kind: 'release_published',
        requestStatus: 'pending',
        leaseExpiresAt: null,
      });
    }
  }
  if (
    (
      input.claimScope === 'release'
      && input.expectedRequestId !== pending.requestId
    )
    || (
      input.claimScope === 'metadata'
      && pending.kind === 'release_published'
    )
  ) {
    return Object.freeze({
      status: 'busy',
      requestId: pending.requestId,
      kind: pending.kind,
      requestStatus: 'pending',
      leaseExpiresAt: null,
    });
  }

  const [claimed] = await transaction.update(workshopRegistryPublicationRequests)
    .set({
      status: 'running',
      allocatedGeneration: sql`nextval('workshop_registry_generation_seq')`,
      attemptCount: sql`${workshopRegistryPublicationRequests.attemptCount} + 1`,
      claimToken: input.claimToken,
      claimedBy: input.claimedBy,
      leaseExpiresAt: claimLeaseExpiration(input.leaseSeconds),
      updatedAt: nextUpdatedAt,
    })
    .where(and(
      eq(workshopRegistryPublicationRequests.requestId, pending.requestId),
      eq(workshopRegistryPublicationRequests.status, 'pending'),
    ))
    .returning();
  if (claimed === undefined) {
    throw persistenceError('state_conflict', 'Registry FIFO claim was lost');
  }
  const request = asClaimedRequest(decodeRequestRow(claimed));
  return Object.freeze({
    status: 'claimed',
    claim: Object.freeze({ recovery: 'new', request }),
  });
}

export async function renewClaim(
  transaction: WorkshopDatabaseTransaction,
  inputValue: Readonly<RegistryPublicationFence & {
    claimedBy: string;
    leaseSeconds: number;
  }>,
): Promise<RegistryPublicationRequestRead> {
  const input = parseInput(renewInputSchema, inputValue);
  const row = await readRequestRow(transaction, input.requestId, true);
  if (
    row === null
    || row.status !== 'running'
    || row.claimToken !== input.claimToken
    || row.claimedBy !== input.claimedBy
  ) {
    throw persistenceError('fence_lost', 'Registry publication claim cannot be renewed');
  }
  const [renewed] = await transaction.update(workshopRegistryPublicationRequests)
    .set({
      leaseExpiresAt: refreshedClaimLeaseExpiration(input.leaseSeconds),
      updatedAt: nextUpdatedAt,
    })
    .where(and(
      eq(workshopRegistryPublicationRequests.requestId, input.requestId),
      eq(workshopRegistryPublicationRequests.status, 'running'),
      eq(workshopRegistryPublicationRequests.claimToken, input.claimToken),
    ))
    .returning();
  if (renewed === undefined) {
    throw persistenceError('fence_lost', 'Registry publication claim renewal lost its fence');
  }
  return decodeRequestRow(renewed);
}
