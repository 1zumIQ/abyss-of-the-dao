import 'server-only';

import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { reservedPackageRecord } from '@daoyuan/domain/resolution/historical-relations';

import {
  lowestWorkshopEntryContentVersion,
  workshopEntryContentVersionHasOperations,
  type WorkshopEntryKind,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import {
  type TrustedPackageReleaseV2,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';

export interface WorkshopTrustedPackageCatalogReadPort<Transaction> {
  loadTrustedPackages(transaction: Transaction): Promise<readonly TrustedPackageV2[]>;
}

export type WorkshopCatalogPackageRecord = Readonly<{
  packageRecordId: string;
  packageId: string;
  type: WorkshopPackageType;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
}>;

export type WorkshopCatalogReleaseRecord = Readonly<{
  releaseId: string;
  packageRecordId: string;
  version: string;
  artifactSha256: string;
  publishedAt: Date;
  yankedAt: Date | null;
  blobIds: readonly string[];
  relations: readonly Readonly<{
    relationKind: 'dependency' | 'conflict';
    targetId: string;
    versionRange: string;
  }>[];
  entries: readonly WorkshopCatalogReleaseEntryRecord[];
}>;

/**
 * A release's facts other than its availability. Projection guards admit only
 * inserts into the rows they come from, so a release ID always names them.
 */
export type WorkshopCatalogReleaseFacts = Omit<WorkshopCatalogReleaseRecord, 'yankedAt'>;
export type WorkshopCatalogReleaseFactsById = ReadonlyMap<string, WorkshopCatalogReleaseFacts>;

/**
 * One persisted release entry. An addition keeps its default switch; a
 * replacement names the exact entry it patches and has no switch of its own.
 */
export type WorkshopCatalogReleaseEntryRecord =
  | Readonly<{ entryId: string; kind: WorkshopEntryKind; operation: 'add'; defaultEnabled: boolean }>
  | Readonly<{ entryId: string; kind: WorkshopEntryKind; operation: 'replace'; target: WorkshopEntryPatchTarget }>;

export class WorkshopTrustedPackageCatalogIntegrityError extends Error {
  readonly _tag = 'WorkshopTrustedPackageCatalogIntegrityError';
  readonly code = 'WORKSHOP_TRUSTED_PACKAGE_CATALOG_INTEGRITY';

  constructor(options?: ErrorOptions) {
    super('Published Workshop package data failed integrity validation', options);
    this.name = 'WorkshopTrustedPackageCatalogIntegrityError';
  }
}

function projectRelease(release: WorkshopCatalogReleaseRecord): TrustedPackageReleaseV2 {
  const dependencies: Record<string, string> = {};
  const conflicts: Record<string, string> = {};
  for (const relation of release.relations) {
    const target = relation.relationKind === 'dependency' ? dependencies : conflicts;
    target[relation.targetId] = relation.versionRange;
  }

  const contentVersion = lowestWorkshopEntryContentVersion(
    release.entries.map(({ kind, operation }) => ({ type: kind, operation })),
  );
  const withOperations = workshopEntryContentVersionHasOperations(contentVersion);

  return {
    availability: release.yankedAt === null ? 'available' : 'yanked',
    version: release.version,
    artifactSha256: release.artifactSha256,
    blobIds: [...release.blobIds].sort(compareUtf16CodeUnits),
    dependencies,
    conflicts,
    // The release's own canonical tag keeps catalog identity independent of
    // the reader's entry-content version.
    contentVersion,
    entries: release.entries.map((entry) => projectEntry(entry, withOperations)),
  };
}

/**
 * Releases without replacements keep the entry shape of their own version,
 * so their catalog identity does not change with the reader.
 */
function projectEntry(
  entry: WorkshopCatalogReleaseEntryRecord,
  withOperations: boolean,
): TrustedPackageReleaseV2['entries'][number] {
  if (entry.operation === 'replace') {
    return { entryId: entry.entryId, kind: entry.kind, operation: 'replace', target: entry.target };
  }
  return withOperations
    ? { entryId: entry.entryId, kind: entry.kind, operation: 'add', defaultEnabled: entry.defaultEnabled }
    : { entryId: entry.entryId, kind: entry.kind, defaultEnabled: entry.defaultEnabled };
}

/** Projects the bounded immutable resolver facts persisted with each release. */
export function projectTrustedPackage(input: Readonly<{
  packageRecord: WorkshopCatalogPackageRecord;
  releases: readonly WorkshopCatalogReleaseRecord[];
}>): TrustedPackageV2 | null {
  const { packageRecord, releases } = input;
  const sortedReleases = [...releases].sort((left, right) => (
    left.publishedAt.getTime() - right.publishedAt.getTime()
      || compareUtf16CodeUnits(left.version, right.version)
      || compareUtf16CodeUnits(left.releaseId, right.releaseId)
  ));
  const firstRelease = sortedReleases[0];
  const hasPublishedMarker = packageRecord.firstPublishedAt !== null;

  if (
    hasPublishedMarker !== (firstRelease !== undefined)
    || (firstRelease !== undefined
      && packageRecord.firstPublishedAt?.getTime() !== firstRelease.publishedAt.getTime())
  ) {
    throw new WorkshopTrustedPackageCatalogIntegrityError();
  }

  const projectedReleases = sortedReleases
    .filter(release => release.entries.length > 0)
    .map(projectRelease);
  // Opening-only releases are published data, not resolver installation candidates.
  if (hasPublishedMarker && projectedReleases.length === 0) return null;
  if (packageRecord.deletedAt !== null) {
    // A tombstone under a built-in ID is retired history. It cannot occupy the card node.
    if (reservedPackageRecord(packageRecord.packageId, true) === 'retired') return null;
    return {
      availability: 'unavailable',
      id: packageRecord.packageId,
      type: packageRecord.type,
      reason: 'soft_deleted',
      releases: projectedReleases,
    };
  }
  if (!hasPublishedMarker) {
    return {
      availability: 'unavailable',
      id: packageRecord.packageId,
      type: packageRecord.type,
      reason: 'not_published',
      releases: [],
    };
  }
  return {
    availability: 'available',
    id: packageRecord.packageId,
    type: packageRecord.type,
    releases: projectedReleases,
  };
}
