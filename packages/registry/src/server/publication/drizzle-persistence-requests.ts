import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';

import {
  registryAvailablePackageSchemaV6,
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
import * as Effect from 'effect/Effect';

import { createDrizzleRegistryAvailabilityAuthorityPersistence } from './drizzle-governance-producer';
import { readReleasePackageProjection } from './drizzle-persistence-metadata';
import {
  requestIdSchema,
  prepareInputSchema,
  nonterminalReleaseReadInputSchema,
} from './persistence-inputs';
import {
  assertExactReleaseDocument,
  assertExactRequestReplay,
  assertSourceChangedAtMatchesSource,
  asNonterminalReleaseRequest,
  canonicalEqual,
  decodeObjectRow,
  decodeHeadRow,
  decodeRequestRow,
  ensureExactEnvironment,
  nextUpdatedAt,
  normalizeSource,
  parseInput,
  persistenceError,
  readRequestByIdempotencyKeyRow,
  readHeadRow,
  readRequestRow,
  readSnapshotByRequestRow,
  releasePackageRelationIds,
  sourceLineage,
  sourcePackageId,
  storeIdentity,
  type RequestRow,
} from './drizzle-persistence-records';
import {
  type LockNonterminalRegistryReleaseRequestInput,
  type LockNonterminalRegistryReleaseRequestResult,
  type PrepareRegistryPublicationRequestInput,
  type PrepareRegistryPublicationRequestResult,
  type RegistryPublicationObjectRead,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
} from './persistence';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export const requireRunningRequest = Effect.fn('registry.publication.persistence.require-running-request')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
): Effect.fn.Return<RequestRow, unknown> {
  const row = yield* readRequestRow(transaction, parseInput(requestIdSchema, requestId), true);
  if (row === null || row.status !== 'running') {
    throw persistenceError('state_conflict', 'Registry request is not running');
  }
  return row;
});

export const readReleaseDocumentObject = Effect.fn('registry.publication.persistence.read-release-document-object')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
): Effect.fn.Return<RegistryPublicationObjectRead, unknown> {
  const request = decodeRequestRow((yield* requireRunningRequest(transaction, requestId)));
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
  const rows = yield* awaitPort(transaction.select().from(workshopRegistryObjects).where(and(
    eq(workshopRegistryObjects.environment, request.environment),
    eq(workshopRegistryObjects.trustDomain, request.trustDomain),
    eq(workshopRegistryObjects.kind, 'release_document'),
    eq(
      workshopRegistryObjects.releasePublicationId,
      request.releasePublicationId,
    ),
    eq(workshopRegistryObjects.plannedReleaseId, request.plannedReleaseId),
  )).limit(2).for('update'));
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
});

const lockRequestSourcePackages = Effect.fn('registry.publication.persistence.lock-request-source-packages')(function* (
  transaction: WorkshopDatabaseTransaction,
  source: RegistrySnapshotPublicationSourceReadData,
  packageRecordId: string | null,
  relatedPackageRecordsInput: Readonly<Record<string, string>> | undefined,
): Effect.fn.Return<boolean, unknown> {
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

  const rows = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(inArray(
    workshopPackages.packageRecordId,
    packageRecordIds,
  )).orderBy(asc(workshopPackages.packageRecordId)).for('update'));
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
});

const readExactPreparedRequest = Effect.fn('registry.publication.persistence.read-exact-prepared-request')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: z.output<typeof prepareInputSchema>,
  normalized: ReturnType<typeof normalizeSource>,
  lineage: ReturnType<typeof sourceLineage>,
): Effect.fn.Return<PrepareRegistryPublicationRequestResult | null, unknown> {
  const requestRow = yield* readRequestByIdempotencyKeyRow(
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
    const [objectRow] = yield* awaitPort(transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, input.environment),
        eq(workshopRegistryObjects.plannedReleaseId, normalized.source.plannedReleaseId),
        eq(workshopRegistryObjects.kind, 'release_document'),
      ))
      .limit(1));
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
});

export const lockNonterminalReleaseRequest = Effect.fn('registry.publication.persistence.lock-nonterminal-release-request')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: LockNonterminalRegistryReleaseRequestInput,
): Effect.fn.Return<LockNonterminalRegistryReleaseRequestResult, unknown> {
  const input = parseInput(nonterminalReleaseReadInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);

  const rows = yield* awaitPort(transaction.select()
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
    .limit(2)
    .for('update'));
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
});

export const prepareRequest = Effect.fn('registry.publication.persistence.prepare-request')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: PrepareRegistryPublicationRequestInput,
  publication: RegistryPublicationPersistence<WorkshopDatabaseTransaction>,
): Effect.fn.Return<PrepareRegistryPublicationRequestResult, unknown> {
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

  const replay = yield* readExactPreparedRequest(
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
    const current = yield* readReleasePackageProjection(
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
    const normalizedTarget = registryAvailablePackageSchemaV6.parse(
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
    const currentTarget = registryAvailablePackageSchemaV6.parse({
      packageId: current.packageId,
      type: current.type,
      availability: 'available',
      publisher: current.publisher,
      releases: [normalizedRelease, ...current.releases],
    });
    // Package authority (readPackageBase in drizzle-governance-producer.ts)
    // projects earlier releases from the newest succeeded source's
    // targetPackage, and no release row checks their counts, contentVersion,
    // thumbnail or relations. This whole-target equality does, so narrowing it
    // requires revisiting that reader.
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
    const current = yield* awaitPort(authority.readCurrentPublisherProfileTarget(
      transaction,
      normalized.source.publisherId,
    ));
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
    const current = yield* awaitPort(authority.readCurrentPackageAvailabilityTarget(
      transaction,
      normalized.source.packageRecordId,
    ));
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
    const current = yield* awaitPort(authority.readCurrentReleaseAvailabilityTarget(
      transaction,
      {
        packageRecordId: input.packageRecordId,
        releaseId: normalized.source.releaseId,
      },
    ));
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

  const packageFactsMatch = yield* lockRequestSourcePackages(
    transaction,
    normalized.source,
    lineage.packageRecordId,
    input.relatedPackageRecords,
  );

  const lockedReplay = yield* readExactPreparedRequest(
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
    const maintenanceHeadRow = yield* readHeadRow(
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
      const [maintenanceSnapshot] = yield* awaitPort(transaction.select({
        indexSha256: workshopRegistryObjects.canonicalSha256,
        indexByteLength: workshopRegistryObjects.canonicalByteLength,
        status: workshopRegistrySnapshots.status,
      }).from(workshopRegistrySnapshots).innerJoin(workshopRegistryObjects, and(
        eq(workshopRegistryObjects.objectId, workshopRegistrySnapshots.indexObjectId),
        eq(workshopRegistryObjects.environment, workshopRegistrySnapshots.environment),
      )).where(
        eq(workshopRegistrySnapshots.snapshotId, maintenanceHead.snapshotId),
      ).limit(1).for('share', { of: workshopRegistrySnapshots }));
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
    const [lockedRelease] = yield* awaitPort(transaction.select({
      releaseId: workshopPackageReleases.releaseId,
    }).from(workshopPackageReleases).where(and(
      eq(workshopPackageReleases.releaseId, normalized.source.releaseId),
      eq(workshopPackageReleases.packageRecordId, lineage.packageRecordId!),
    )).limit(1).for('share'));
    const [release] = lockedRelease
      ? (yield* awaitPort(transaction.select().from(workshopPackageReleaseLineage).where(eq(
          workshopPackageReleaseLineage.releaseId,
          lockedRelease.releaseId,
        ))))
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
    const [pkg] = yield* awaitPort(transaction.select({
      packageId: workshopPackages.packageId,
      deletedAt: workshopPackages.deletedAt,
      availabilityRevision: workshopPackages.availabilityRevision,
      availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
    }).from(workshopPackages).where(eq(
      workshopPackages.packageRecordId,
      normalized.source.packageRecordId,
    )).limit(1).for('share'));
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

  const insertedRequests = yield* awaitPort(transaction.insert(workshopRegistryPublicationRequests)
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
    })
    .onConflictDoNothing()
    .returning({ requestId: workshopRegistryPublicationRequests.requestId }));

  const [requestRow] = yield* awaitPort(transaction.select()
    .from(workshopRegistryPublicationRequests)
    .where(and(
      eq(workshopRegistryPublicationRequests.environment, input.environment),
      eq(workshopRegistryPublicationRequests.idempotencyKey, input.idempotencyKey),
    ))
    .limit(1));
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
    const insertedObjects = yield* awaitPort(transaction.insert(workshopRegistryObjects).values({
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
    }).onConflictDoNothing().returning({ objectId: workshopRegistryObjects.objectId }));
    objectChanged = insertedObjects.length === 1;

    const [objectRow] = yield* awaitPort(transaction.select().from(workshopRegistryObjects)
      .where(and(
        eq(workshopRegistryObjects.environment, input.environment),
        eq(workshopRegistryObjects.plannedReleaseId, normalized.source.plannedReleaseId),
        eq(workshopRegistryObjects.kind, 'release_document'),
      ))
      .limit(1));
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
});

export const startRequest = Effect.fn('registry.publication.persistence.start-request')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestId: string,
): Effect.fn.Return<RegistryPublicationRequestRead | null, unknown> {
  const row = yield* readRequestRow(transaction, parseInput(requestIdSchema, requestId), true);
  if (row === null || row.status === 'failed' || row.status === 'succeeded') return null;
  if (row.status === 'running') {
    const snapshot = yield* readSnapshotByRequestRow(transaction, requestId, true);
    if (snapshot?.status === 'ready') return decodeRequestRow(row);
    const headRow = yield* readHeadRow(transaction, row.environment);
    const head = headRow === null ? null : decodeHeadRow(headRow);
    const obsoletePlan = snapshot?.status === 'building' && (
      snapshot.previousSnapshotId !== (head?.snapshotId ?? null)
      || snapshot.expectedCurrentEtag !== (head?.currentEtag ?? null)
      || snapshot.expectedHeadRevision !== (head?.revision ?? null)
    );
    if (obsoletePlan) {
      // Unsigned building plans cannot have reached R2 current. The next
      // generation will compose against the new head using the same request.
      yield* awaitPort(transaction.delete(workshopRegistrySnapshots)
        .where(eq(workshopRegistrySnapshots.snapshotId, snapshot.snapshotId)));
    } else if (snapshot !== null || head === null
      || (row.allocatedGeneration !== null && row.allocatedGeneration > BigInt(head.generation))) {
      return decodeRequestRow(row);
    }
  }

  const [started] = yield* awaitPort(transaction.update(workshopRegistryPublicationRequests)
    .set({
      status: 'running',
      allocatedGeneration: sql`nextval('workshop_registry_generation_seq')`,
      updatedAt: nextUpdatedAt,
    })
    .where(eq(workshopRegistryPublicationRequests.requestId, requestId))
    .returning());
  if (started === undefined) {
    throw persistenceError('state_conflict', 'Registry request could not be started');
  }
  return decodeRequestRow(started);
});
