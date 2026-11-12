import 'server-only';

import {
  and,
  asc,
  eq,
  inArray,
} from 'drizzle-orm';

import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublications,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createDrizzleRegistryAvailabilityAuthorityPersistence } from './drizzle-governance-producer';
import {
  acquireWriterLock,
  decodeRequestRow,
  decodeSnapshotRow,
  selectSnapshotRows,
  ensureExactEnvironment,
  packageWithdrawalReservationInputSchema,
  parseInput,
  persistenceError,
  queueInspectionInputSchema,
} from './drizzle-persistence-records';
import {
  type RegistryPackageWithdrawalReservationRead,
  type RegistryPublicationEnvironment,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
  type RegistryPublicationSnapshotRead,
  type RegistryReleasePackageProjectionRead,
} from './persistence';

export async function readReleasePackageProjection(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    packageRecordId: string;
    environment: RegistryPublicationEnvironment;
  }>,
  publication: RegistryPublicationPersistence<WorkshopDatabaseTransaction>,
): Promise<RegistryReleasePackageProjectionRead | null> {
  const authority = await createDrizzleRegistryAvailabilityAuthorityPersistence(
    input.environment,
    publication,
  ).readCurrentReleasePackageAuthorityBase(
    transaction,
    input.packageRecordId,
  );
  if (authority.package.type === 'dlc') {
    if (authority.publisherAuthority.type !== 'dlc') {
      throw persistenceError(
        'data_integrity',
        'Registry DLC publisher authority is invalid',
      );
    }
    return Object.freeze({
      ...authority.package,
      releases: authority.releases,
      availability: authority.availability,
      availabilityRevision: authority.availabilityRevision,
      availabilityUpdatedAt: authority.availabilityUpdatedAt,
      publisherAuthority: authority.publisherAuthority,
    });
  }
  if (authority.publisherAuthority.type !== 'mod') {
    throw persistenceError(
      'data_integrity',
      'Registry MOD publisher authority is invalid',
    );
  }
  return Object.freeze({
    ...authority.package,
    releases: authority.releases,
    availability: authority.availability,
    availabilityRevision: authority.availabilityRevision,
    availabilityUpdatedAt: authority.availabilityUpdatedAt,
    publisherAuthority: authority.publisherAuthority,
  });
}

export async function lockPackageWithdrawalReservation(
  transaction: WorkshopDatabaseTransaction,
  inputValue: Readonly<{
    packageRecordId: string;
    environment: RegistryPublicationEnvironment;
    trustDomain: RegistryPublicationEnvironment;
  }>,
): Promise<RegistryPackageWithdrawalReservationRead> {
  const input = parseInput(packageWithdrawalReservationInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  const packageRecordId = input.packageRecordId;
  const [lockedPackage] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  )).limit(1).for('update');
  if (lockedPackage === undefined) {
    throw persistenceError(
      'not_found',
      'Registry package withdrawal reservation owner was not found',
    );
  }

  const discoveredRequests = await transaction.select({
    requestId: workshopRegistryPublicationRequests.requestId,
    environment: workshopRegistryPublicationRequests.environment,
    trustDomain: workshopRegistryPublicationRequests.trustDomain,
    releasePublicationId: workshopRegistryPublicationRequests.releasePublicationId,
    status: workshopRegistryPublicationRequests.status,
  }).from(workshopRegistryPublicationRequests).where(and(
    eq(workshopRegistryPublicationRequests.packageRecordId, packageRecordId),
    eq(workshopRegistryPublicationRequests.kind, 'release_published'),
  )).orderBy(asc(workshopRegistryPublicationRequests.requestId));
  if (discoveredRequests.length === 0) return Object.freeze({ status: 'clear' });
  if (discoveredRequests.some((request) => (
    request.environment !== input.environment
    || request.trustDomain !== input.trustDomain
  ))) {
    const discovered = discoveredRequests[0]!;
    return Object.freeze({
      status: 'integrity',
      requestId: discovered.requestId,
      requestStatus: discovered.status,
      snapshotStatus: null,
    });
  }

  const releasePublicationIds = [...new Set(discoveredRequests.flatMap((request) => (
    request.releasePublicationId === null ? [] : [request.releasePublicationId]
  )))].sort(compareBinaryText);
  const lockedPublicationIds = releasePublicationIds.length === 0
    ? []
    : await transaction.select({
      releasePublicationId: workshopReleasePublications.releasePublicationId,
    }).from(workshopReleasePublications).where(inArray(
      workshopReleasePublications.releasePublicationId,
      releasePublicationIds,
    )).orderBy(asc(workshopReleasePublications.releasePublicationId)).for('update');
  const publications = lockedPublicationIds.length === 0
    ? []
    : await transaction.select({
        releasePublicationId: workshopReleasePublications.releasePublicationId,
        packageRecordId: workshopReleasePublications.packageRecordId,
        packageId: workshopPackages.packageId,
        version: workshopReleasePublications.version,
        plannedReleaseId: workshopReleasePublications.plannedReleaseId,
        status: workshopReleasePublications.status,
      }).from(workshopReleasePublications).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopReleasePublications.packageRecordId,
        ),
      ).where(inArray(
        workshopReleasePublications.releasePublicationId,
        lockedPublicationIds.map(({ releasePublicationId }) => releasePublicationId),
      ));
  const publicationById = new Map(publications.map((publication) => [
    publication.releasePublicationId,
    publication,
  ]));
  await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.packageRecordId,
    packageRecordId,
  )).orderBy(asc(workshopPackageReleases.releaseId)).for('update');

  // Package/publication authority is locked before the global writer. Request
  // and snapshot rows are locked only afterwards, matching claim/finalize.
  await acquireWriterLock(transaction, input.trustDomain);

  const requestRows = await transaction.select().from(
    workshopRegistryPublicationRequests,
  ).where(and(
    eq(workshopRegistryPublicationRequests.packageRecordId, packageRecordId),
    eq(workshopRegistryPublicationRequests.kind, 'release_published'),
  )).orderBy(asc(workshopRegistryPublicationRequests.requestId)).for('update');
  if (
    requestRows.length !== discoveredRequests.length
    || requestRows.some((request, index) => (
      request.requestId !== discoveredRequests[index]?.requestId
      || request.releasePublicationId
        !== discoveredRequests[index]?.releasePublicationId
    ))
  ) {
    const discovered = discoveredRequests[0]!;
    return Object.freeze({
      status: 'integrity',
      requestId: discovered.requestId,
      requestStatus: discovered.status,
      snapshotStatus: null,
    });
  }

  const requestIds = requestRows.map(({ requestId }) => requestId);
  const snapshotRows = await selectSnapshotRows(transaction).where(inArray(
    workshopRegistrySnapshots.requestId,
    requestIds,
  )).orderBy(asc(workshopRegistrySnapshots.requestId)).for('update', { of: workshopRegistrySnapshots });
  const snapshotByRequest = new Map(snapshotRows.map((snapshot) => [
    snapshot.requestId,
    snapshot,
  ]));

  let blocked: Extract<RegistryPackageWithdrawalReservationRead, {
    status: 'blocked';
  }> | null = null;
  for (const requestRow of requestRows) {
    let request: RegistryPublicationRequestRead;
    let snapshot: RegistryPublicationSnapshotRead | null;
    try {
      request = decodeRequestRow(requestRow);
      const snapshotRow = snapshotByRequest.get(request.requestId);
      snapshot = snapshotRow === undefined ? null : decodeSnapshotRow(snapshotRow);
    } catch (cause) {
      return Object.freeze({
        status: 'integrity',
        cause,
        requestId: requestRow.requestId,
        requestStatus: requestRow.status,
        snapshotStatus: snapshotByRequest.get(requestRow.requestId)?.status ?? null,
      });
    }
    const snapshotStatus = snapshot?.status ?? null;
    const publication = request.releasePublicationId === null
      ? undefined
      : publicationById.get(request.releasePublicationId);
    if (
      request.kind !== 'release_published'
      || request.source.kind !== 'release_published'
      || request.packageRecordId !== packageRecordId
      || request.releasePublicationId !== request.source.releasePublicationId
      || request.plannedReleaseId !== request.source.plannedReleaseId
      || publication === undefined
      || publication.packageRecordId !== packageRecordId
      || publication.packageId !== request.source.package.packageId
      || publication.version !== request.source.release.version
      || publication.plannedReleaseId !== request.source.plannedReleaseId
      || (snapshot !== null && (
        snapshot.requestId !== request.requestId
        || snapshot.environment !== request.environment
        || snapshot.trustDomain !== request.trustDomain
        || snapshot.sourceHash !== request.sourceHash
      ))
    ) {
      return Object.freeze({
        status: 'integrity',
        requestId: request.requestId,
        requestStatus: request.status,
        snapshotStatus,
      });
    }
    if (
      request.status === 'succeeded'
      && publication.status === 'succeeded'
      && snapshotStatus === 'published'
    ) continue;
    if (
      request.status === 'failed'
      && publication.status === 'failed'
      && (
        snapshot === null
        || (
          snapshot.status === 'failed'
          && snapshot.descriptor === null
          && snapshot.objectsVerifiedAt === null
        )
      )
    ) continue;
    const coreActive = publication.status === 'pending'
      || publication.status === 'running';
    const active = (
      coreActive
      && request.status === 'pending'
      && snapshotStatus === null
    )
      || (
        coreActive
        && request.status === 'running'
        && (
          snapshotStatus === null
          || snapshotStatus === 'building'
          || snapshotStatus === 'ready'
        )
      );
    if (!active) {
      return Object.freeze({
        status: 'integrity',
        requestId: request.requestId,
        requestStatus: request.status,
        snapshotStatus,
      });
    }
    blocked ??= Object.freeze({
      status: 'blocked',
      requestId: request.requestId,
      requestStatus: request.status,
      snapshotStatus,
    });
  }
  return blocked ?? Object.freeze({ status: 'clear' });
}

export async function hasPublishedReleases(
  transaction: WorkshopDatabaseTransaction,
): Promise<boolean> {
  const [row] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).limit(1);
  return row !== undefined;
}

export async function hasQueuedRequests(
  transaction: WorkshopDatabaseTransaction,
  inputValue: Readonly<{
    environment: RegistryPublicationEnvironment;
    trustDomain: RegistryPublicationEnvironment;
  }>,
): Promise<boolean> {
  const input = parseInput(queueInspectionInputSchema, inputValue);
  ensureExactEnvironment(input.environment, input.trustDomain);
  await acquireWriterLock(transaction, input.trustDomain);
  const [row] = await transaction.select({
    requestId: workshopRegistryPublicationRequests.requestId,
  }).from(workshopRegistryPublicationRequests).where(and(
    eq(workshopRegistryPublicationRequests.environment, input.environment),
    eq(workshopRegistryPublicationRequests.trustDomain, input.trustDomain),
    inArray(workshopRegistryPublicationRequests.status, ['pending', 'running']),
  )).limit(1);
  return row !== undefined;
}
