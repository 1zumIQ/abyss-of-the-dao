import 'server-only';

import {
  trustedPackageSchemaV1,
  type TrustedPackageReleaseV1,
  type TrustedPackageV1,
} from '@/modules/resolution/domain/contracts';

export interface WorkshopTrustedPackageCatalogReadPort<Transaction> {
  loadTrustedPackages(transaction: Transaction): Promise<readonly TrustedPackageV1[]>;
}

export type WorkshopCatalogPackageRecord = Readonly<{
  packageRecordId: string;
  packageId: string;
  type: 'dlc' | 'mod';
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
}>;

export type WorkshopCatalogReleaseRecord = Readonly<{
  releaseId: string;
  packageRecordId: string;
  packageId: string;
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
    kind: 'worldbook' | 'character' | 'regex';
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

function compareBinaryText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function projectRelease(release: WorkshopCatalogReleaseRecord): TrustedPackageReleaseV1 {
  const dependencies: Record<string, string> = {};
  const conflicts: Record<string, string> = {};
  for (const relation of release.relations) {
    const target = relation.relationKind === 'dependency' ? dependencies : conflicts;
    if (Object.hasOwn(target, relation.targetId)) {
      throw new WorkshopTrustedPackageCatalogIntegrityError();
    }
    target[relation.targetId] = relation.versionRange;
  }

  return {
    availability: release.yankedAt === null ? 'available' : 'yanked',
    version: release.version,
    artifactSha256: release.artifactSha256,
    blobIds: [...release.blobIds].sort(compareBinaryText),
    dependencies,
    conflicts,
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
}>): TrustedPackageV1 | null {
  const { packageRecord, releases } = input;
  const sortedReleases = [...releases].sort((left, right) => (
    left.publishedAt.getTime() - right.publishedAt.getTime()
      || compareBinaryText(left.version, right.version)
      || compareBinaryText(left.releaseId, right.releaseId)
  ));
  const firstRelease = sortedReleases[0];
  const hasPublishedMarker = packageRecord.firstPublishedAt !== null;

  if (
    hasPublishedMarker !== (firstRelease !== undefined)
    || (firstRelease !== undefined
      && packageRecord.firstPublishedAt?.getTime() !== firstRelease.publishedAt.getTime())
    || releases.some((release) => (
      release.packageRecordId !== packageRecord.packageRecordId
      || release.packageId !== packageRecord.packageId
    ))
  ) {
    throw new WorkshopTrustedPackageCatalogIntegrityError();
  }

  const projectedReleases = sortedReleases
    .filter(release => release.entries.length > 0)
    .map(projectRelease);
  // Opening-only releases are published data, not resolver installation candidates.
  if (hasPublishedMarker && projectedReleases.length === 0) return null;
  if (packageRecord.deletedAt !== null) {
    return trustedPackageSchemaV1.parse({
      availability: 'unavailable',
      id: packageRecord.packageId,
      type: packageRecord.type,
      reason: 'soft_deleted',
      releases: projectedReleases,
    });
  }
  if (!hasPublishedMarker) {
    return trustedPackageSchemaV1.parse({
      availability: 'unavailable',
      id: packageRecord.packageId,
      type: packageRecord.type,
      reason: 'not_published',
      releases: [],
    });
  }
  return trustedPackageSchemaV1.parse({
    availability: 'available',
    id: packageRecord.packageId,
    type: packageRecord.type,
    releases: projectedReleases,
  });
}
