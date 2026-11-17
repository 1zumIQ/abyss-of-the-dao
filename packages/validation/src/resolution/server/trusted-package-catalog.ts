import 'server-only';

import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import {
  lowestWorkshopEntryContentVersion,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';
import {
  type TrustedPackageReleaseV2,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';

/** Kinds of every readable entry-content version. */
type WorkshopEntryKind = WorkshopEntryKindAt<WorkshopEntryContentVersion>;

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
  entries: readonly Readonly<{
    entryId: string;
    kind: WorkshopEntryKind;
    defaultEnabled: boolean;
  }>[];
}>;

export class WorkshopTrustedPackageCatalogIntegrityError extends Error {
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

  return {
    availability: release.yankedAt === null ? 'available' : 'yanked',
    version: release.version,
    artifactSha256: release.artifactSha256,
    blobIds: [...release.blobIds].sort(compareUtf16CodeUnits),
    dependencies,
    conflicts,
    // The release's own canonical tag keeps catalog identity independent of
    // the reader's entry-content version.
    contentVersion: lowestWorkshopEntryContentVersion(release.entries.map(({ kind }) => ({ type: kind }))),
    entries: release.entries.map(({ entryId, kind, defaultEnabled }) => ({
      entryId,
      kind,
      defaultEnabled,
    })),
  };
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
