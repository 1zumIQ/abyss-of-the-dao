import 'server-only';

import semver from 'semver';
import { z } from 'zod';

import { packageVersionSchema, publisherIdSchema } from '@/modules/content/domain';
import {
  MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  WorkshopRegistryError,
  decodePackageListCursor,
  decodeRegistryTargetsCursor,
  encodePackageListCursor,
  encodeRegistryTargetsCursor,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicPackageListItemSchemaV1,
  publicPublisherDetailSchemaV1,
  publicPublisherSummarySchemaV1,
  publicReleaseSummarySchemaV1,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
  registryTargetsResponseDataSchemaV1,
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
  registryArtifactIdentitySchemaV1,
  registryArtifactPathnameSchemaV1,
  registryPackageAvailabilitySchemaV1,
  registryRelationMapSchemaV1,
  registryReleaseAvailabilitySchemaV1,
  registryReleaseDocumentLocatorSchemaV1,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicPackageListItemV1,
  type PublicPublisherDetailV1,
  type PublicPublisherSummaryV1,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseDataV1,
  type RegistryAvailablePackageReleaseV1,
  type RegistryAvailablePackageV1,
} from '@/modules/registry/domain';
import {
  cardComponentIdSchemaV1,
  compareBinaryText,
  findSelectedDependencyPathToCore,
  packageIdSchemaV1,
  packageTypeSchemaV1,
  type SelectedResolutionNode,
} from '@/modules/resolution/domain';

import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';

const materializedReleaseContentCountsSchemaV1 = z.strictObject({
  worldbook: z.number().int().nonnegative().safe(),
  character: z.number().int().nonnegative().safe(),
  regex: z.number().int().nonnegative().safe(),
  styles: z.number().int().nonnegative().safe(),
  assets: z.number().int().nonnegative().safe(),
});

const materializedReleaseRelationCountsSchemaV1 = z.strictObject({
  dependencies: z.number().int().positive().safe(),
  conflicts: z.number().int().nonnegative().safe(),
});

const materializedAvailableArtifactSchemaV1 = z.strictObject({
  ...registryArtifactIdentitySchemaV1.shape,
  pathname: registryArtifactPathnameSchemaV1,
  downloadUrl: registryArtifactDownloadPathSchemaV1,
});

const materializedYankedArtifactSchemaV1 = z.strictObject({
  ...registryArtifactIdentitySchemaV1.shape,
});

const materializedExactReleaseCommonShapeV1 = {
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  ...publicReleaseSummarySchemaV1.shape,
  contentCounts: materializedReleaseContentCountsSchemaV1,
  relationCounts: materializedReleaseRelationCountsSchemaV1,
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
  releaseDocument: registryReleaseDocumentLocatorSchemaV1,
} as const;

function addPackageIdentityIssues(
  value: Readonly<{
    packageId: string;
    type: 'dlc' | 'mod';
    publisher: PublicPublisherSummaryV1 | null;
  }>,
  context: z.RefinementCtx,
): void {
  if (!value.packageId.startsWith(`${value.type}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its public package ID',
    });
  }
  if (value.type === 'dlc' && value.publisher !== null) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'DLC packages cannot have a public publisher projection',
    });
  }
  if (
    value.type === 'mod'
    && (
      value.publisher === null
      || !value.packageId.startsWith(`mod:${value.publisher.publisherId}.`)
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'MOD publisher must match its public package ID',
    });
  }
}

function addExactReleaseIssues(
  value: Readonly<{
    packageId: string;
    type: 'dlc' | 'mod';
    publisher: PublicPublisherSummaryV1 | null;
    relationCounts: Readonly<{ dependencies: number; conflicts: number }>;
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
  }>,
  context: z.RefinementCtx,
): void {
  addPackageIdentityIssues(value, context);
  if (
    value.relationCounts.dependencies !== Object.keys(value.dependencies).length
    || value.relationCounts.conflicts !== Object.keys(value.conflicts).length
  ) {
    context.addIssue({
      code: 'custom',
      path: ['relationCounts'],
      message: 'Release relation counts must match the complete relation maps',
    });
  }
}

const materializedAvailableExactReleaseSchemaV1 = z.strictObject({
  ...materializedExactReleaseCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  artifact: materializedAvailableArtifactSchemaV1,
}).superRefine(addExactReleaseIssues);

const materializedYankedExactReleaseSchemaV1 = z.strictObject({
  ...materializedExactReleaseCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
  artifact: materializedYankedArtifactSchemaV1,
}).superRefine(addExactReleaseIssues);

/**
 * Index-only exact release projection. Unlike the legacy Neon projection, it
 * does not invent `.dymod` signing-key or README-presence facts that are not in
 * the Registry Index. A yanked release structurally cannot expose an install
 * pathname or download URL.
 */
export const materializedExactReleaseSchemaV1 = z.union([
  materializedAvailableExactReleaseSchemaV1,
  materializedYankedExactReleaseSchemaV1,
]);

export const materializedReleaseHistoryItemSchemaV1 = z.strictObject({
  ...publicReleaseSummarySchemaV1.shape,
  availability: registryReleaseAvailabilitySchemaV1,
});

export const materializedReleaseHistorySchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  releases: z.array(materializedReleaseHistoryItemSchemaV1)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine((history, context) => {
  if (!history.packageId.startsWith(`${history.type}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its public package ID',
    });
  }
  const versions = new Set<string>();
  history.releases.forEach((release, index) => {
    if (versions.has(release.version)) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'version'],
        message: 'Release history versions must be unique',
      });
    }
    versions.add(release.version);
    if (
      index > 0
      && semver.compare(history.releases[index - 1].version, release.version) <= 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'version'],
        message: 'Release history must use descending SemVer order',
      });
    }
  });
});

const materializedAvailableReleaseSummarySchemaV1 = z.strictObject({
  ...publicReleaseSummarySchemaV1.shape,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
});

export const materializedPackageSummarySchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: materializedAvailableReleaseSummarySchemaV1.nullable(),
}).superRefine(addPackageIdentityIssues);

export const materializedPackageDetailSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: materializedAvailableExactReleaseSchemaV1.nullable(),
}).superRefine((detail, context) => {
  addPackageIdentityIssues(detail, context);
  if (
    detail.latestRelease !== null
    && (
      detail.latestRelease.packageId !== detail.packageId
      || detail.latestRelease.type !== detail.type
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['latestRelease'],
      message: 'Latest release must belong to the package detail',
    });
  }
});

type MaterializedReleaseSummaryLike = Readonly<{
  version: string;
  displayName: string;
  summary: string;
  publishedAt: string;
  availability: 'available' | 'yanked';
}>;

function releaseSummariesMatch(
  left: MaterializedReleaseSummaryLike,
  right: MaterializedReleaseSummaryLike,
): boolean {
  return left.version === right.version
    && left.displayName === right.displayName
    && left.summary === right.summary
    && left.publishedAt === right.publishedAt
    && left.availability === right.availability;
}

function addLatestReleaseHistoryIssues(
  latestRelease: MaterializedReleaseSummaryLike | null,
  history: z.infer<typeof materializedReleaseHistorySchemaV1>,
  context: z.RefinementCtx,
  path: readonly PropertyKey[],
): void {
  const expectedLatest = history.releases.find(({ availability }) => (
    availability === registryReleaseAvailabilitySchemaV1.enum.available
  )) ?? null;
  if (
    (latestRelease === null) !== (expectedLatest === null)
    || (
      latestRelease !== null
      && expectedLatest !== null
      && !releaseSummariesMatch(latestRelease, expectedLatest)
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: [...path],
      message: 'Latest release must match the highest available history release',
    });
  }
}

export const materializedLatestPackagePageSchemaV1 = z.strictObject({
  detail: materializedPackageDetailSchemaV1,
  history: materializedReleaseHistorySchemaV1,
}).superRefine((page, context) => {
  if (
    page.detail.packageId !== page.history.packageId
    || page.detail.type !== page.history.type
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Latest package page projections must share one package identity',
    });
  }
  addLatestReleaseHistoryIssues(
    page.detail.latestRelease,
    page.history,
    context,
    ['detail', 'latestRelease'],
  );
});

export const materializedExactReleasePageSchemaV1 = z.strictObject({
  package: materializedPackageSummarySchemaV1,
  release: materializedExactReleaseSchemaV1,
  history: materializedReleaseHistorySchemaV1,
}).superRefine((page, context) => {
  if (
    page.package.packageId !== page.release.packageId
    || page.package.packageId !== page.history.packageId
    || page.package.type !== page.release.type
    || page.package.type !== page.history.type
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Exact release page projections must share one package identity',
    });
  }
  addLatestReleaseHistoryIssues(
    page.package.latestRelease,
    page.history,
    context,
    ['package', 'latestRelease'],
  );
  const matchingHistoryRelease = page.history.releases.find(({ version }) => (
    version === page.release.version
  ));
  if (
    matchingHistoryRelease === undefined
    || !releaseSummariesMatch(page.release, matchingHistoryRelease)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['release'],
      message: 'Exact release must match its package history projection',
    });
  }
});

export const materializedPublisherPageSchemaV1 = z.strictObject({
  publisher: publicPublisherDetailSchemaV1,
  packages: packageListResponseDataSchemaV1,
});

export type MaterializedExactReleaseV1 = z.infer<
  typeof materializedExactReleaseSchemaV1
>;
export type MaterializedReleaseHistoryV1 = z.infer<
  typeof materializedReleaseHistorySchemaV1
>;
export type MaterializedPackageSummaryV1 = z.infer<
  typeof materializedPackageSummarySchemaV1
>;
export type MaterializedPackageDetailV1 = z.infer<
  typeof materializedPackageDetailSchemaV1
>;
export type MaterializedLatestPackagePageV1 = z.infer<
  typeof materializedLatestPackagePageSchemaV1
>;
export type MaterializedExactReleasePageV1 = z.infer<
  typeof materializedExactReleasePageSchemaV1
>;
export type MaterializedPublisherPageV1 = z.infer<
  typeof materializedPublisherPageSchemaV1
>;

export type MaterializedRegistryQuery = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getPublisher: (publisherId: string) => PublicPublisherDetailV1;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  getPublisherPage: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<MaterializedPublisherPageV1>;
  getPackage: (packageId: string) => MaterializedPackageDetailV1;
  getLatestRelease: (packageId: string) => MaterializedExactReleaseV1 | null;
  getLatestPackagePage: (packageId: string) => MaterializedLatestPackagePageV1;
  getReleaseHistory: (packageId: string) => MaterializedReleaseHistoryV1;
  getExactRelease: (packageId: string, version: string) => MaterializedExactReleaseV1;
  getExactReleasePage: (
    packageId: string,
    version: string,
  ) => MaterializedExactReleasePageV1;
  listTargets: (
    query: RegistryTargetsQueryV1,
  ) => Promise<RegistryTargetsResponseDataV1>;
}>;

type AvailableIndexRelease = Extract<
  RegistryAvailablePackageReleaseV1,
  Readonly<{ availability: 'available' }>
>;

type DirectoryCandidate = Readonly<{
  package: RegistryAvailablePackageV1;
  latestRelease: AvailableIndexRelease;
  item: PublicPackageListItemV1;
}>;

function registryNotFound(
  code: 'PACKAGE_NOT_FOUND' | 'RELEASE_NOT_FOUND' | 'PUBLISHER_NOT_FOUND',
): WorkshopRegistryError {
  return new WorkshopRegistryError(code, code.replaceAll('_', ' ').toLowerCase());
}

function parsePackageId(value: string): string {
  const parsed = packageIdSchemaV1.safeParse(value);
  if (!parsed.success) throw registryNotFound('PACKAGE_NOT_FOUND');
  return parsed.data;
}

function parseVersion(value: string): string {
  const parsed = packageVersionSchema.safeParse(value);
  if (!parsed.success) throw registryNotFound('RELEASE_NOT_FOUND');
  return parsed.data;
}

function parsePublisherId(value: string): string {
  const parsed = publisherIdSchema.safeParse(value);
  if (!parsed.success) throw registryNotFound('PUBLISHER_NOT_FOUND');
  return parsed.data;
}

function publicPublisher(
  publisher: RegistryAvailablePackageV1['publisher'],
): PublicPublisherSummaryV1 | null {
  return publisher === null
    ? null
    : publicPublisherSummarySchemaV1.parse(publisher);
}

function releaseSummary(
  release: RegistryAvailablePackageReleaseV1,
): z.infer<typeof materializedReleaseHistoryItemSchemaV1> {
  return materializedReleaseHistoryItemSchemaV1.parse({
    version: release.version,
    displayName: release.displayName,
    summary: release.summary,
    publishedAt: release.publishedAt,
    availability: release.availability,
  });
}

function exactRelease(
  workshopPackage: RegistryAvailablePackageV1,
  release: RegistryAvailablePackageReleaseV1,
): MaterializedExactReleaseV1 {
  const common = {
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    version: release.version,
    displayName: release.displayName,
    summary: release.summary,
    publishedAt: release.publishedAt,
    contentCounts: {
      worldbook: release.counts.worldbookEntries,
      character: release.counts.characterEntries,
      regex: release.counts.regexEntries,
      styles: release.counts.styles,
      assets: release.counts.assets,
    },
    relationCounts: {
      dependencies: release.counts.dependencies,
      conflicts: release.counts.conflicts,
    },
    dependencies: release.dependencies,
    conflicts: release.conflicts,
    releaseDocument: release.releaseDocument,
  } as const;

  return materializedExactReleaseSchemaV1.parse(release.availability === 'available'
    ? {
        ...common,
        availability: release.availability,
        artifact: {
          ...release.artifact,
          downloadUrl: registryArtifactDownloadApiPath(
            workshopPackage.packageId,
            release.version,
          ),
        },
      }
    : {
        ...common,
        availability: release.availability,
        artifact: release.artifact,
      });
}

function latestAvailableRelease(
  workshopPackage: RegistryAvailablePackageV1,
): AvailableIndexRelease | null {
  return workshopPackage.releases.find((release): release is AvailableIndexRelease => (
    release.availability === registryReleaseAvailabilitySchemaV1.enum.available
  )) ?? null;
}

function projectListItem(
  workshopPackage: RegistryAvailablePackageV1,
  release: DirectoryCandidate['latestRelease'],
): PublicPackageListItemV1 {
  return publicPackageListItemSchemaV1.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    latestRelease: releaseSummary(release),
    publisher: publicPublisher(workshopPackage.publisher),
  });
}

function compareIsoInstants(left: string, right: string): number {
  const leftMilliseconds = Date.parse(left);
  const rightMilliseconds = Date.parse(right);
  if (leftMilliseconds !== rightMilliseconds) {
    return leftMilliseconds < rightMilliseconds ? -1 : 1;
  }

  const subMilliseconds = (value: string) => (
    value.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/u)?.[1].slice(3) ?? ''
  );
  const leftFraction = subMilliseconds(left);
  const rightFraction = subMilliseconds(right);
  const width = Math.max(leftFraction.length, rightFraction.length);
  const normalizedLeft = leftFraction.padEnd(width, '0');
  const normalizedRight = rightFraction.padEnd(width, '0');
  return normalizedLeft < normalizedRight
    ? -1
    : normalizedLeft > normalizedRight
      ? 1
      : 0;
}

function compareDirectoryCandidates(left: DirectoryCandidate, right: DirectoryCandidate): number {
  const byPublishedAt = compareIsoInstants(
    right.latestRelease.publishedAt,
    left.latestRelease.publishedAt,
  );
  return byPublishedAt !== 0
    ? byPublishedAt
    : compareBinaryText(left.package.packageId, right.package.packageId);
}

function directoryCandidateMatchesQuery(
  candidate: DirectoryCandidate,
  query: string | null,
): boolean {
  if (query === null) return true;
  const normalizedQuery = query.toLowerCase();
  const publisher = candidate.package.publisher;
  return [
    candidate.package.packageId,
    candidate.latestRelease.displayName,
    candidate.latestRelease.summary,
    publisher?.currentDisplayName,
  ].some((value) => value?.toLowerCase().includes(normalizedQuery) === true);
}

function candidateIsAfterCursor(
  candidate: DirectoryCandidate,
  cursor: Readonly<{ latestPublishedAt: string; packageId: string }> | null,
): boolean {
  if (cursor === null) return true;
  const byPublishedAt = compareIsoInstants(
    candidate.latestRelease.publishedAt,
    cursor.latestPublishedAt,
  );
  return byPublishedAt < 0 || (
    byPublishedAt === 0
    && compareBinaryText(candidate.package.packageId, cursor.packageId) > 0
  );
}

type MaterializedCardManifest = MaterializedRegistrySnapshot[
  'index'
]['cardManifests'][number];

type MaterializedComponentTargetCandidate = Readonly<{
  kind: 'component';
  targetId: string;
  displayName: string;
  availableVersions: readonly string[];
  availableVersionsTruncated: boolean;
}>;

type MaterializedPackageTargetCandidate = Readonly<{
  kind: 'package';
  targetId: string;
  workshopPackage: RegistryAvailablePackageV1;
  latestRelease: AvailableIndexRelease;
  availableVersions: readonly string[];
  availableVersionsTruncated: boolean;
}>;

type MaterializedTargetCandidate =
  | MaterializedComponentTargetCandidate
  | MaterializedPackageTargetCandidate;

function componentTargetCandidates(
  manifests: readonly MaterializedCardManifest[],
): MaterializedComponentTargetCandidate[] {
  const components = new Map<string, {
    displayNames: Map<string, string>;
    versions: Set<string>;
  }>();
  for (const manifest of manifests) {
    for (const component of manifest.components) {
      const existing = components.get(component.id) ?? {
        displayNames: new Map<string, string>(),
        versions: new Set<string>(),
      };
      existing.displayNames.set(manifest.coreVersion, component.displayName);
      existing.versions.add(manifest.coreVersion);
      components.set(component.id, existing);
    }
  }
  return [...components.entries()].map(([rawTargetId, component]) => {
    const targetId = cardComponentIdSchemaV1.parse(rawTargetId);
    const versions = [...component.versions].sort(semver.rcompare);
    const latestVersion = versions[0];
    if (latestVersion === undefined) {
      throw new TypeError('Registry component has no materialized version');
    }
    return Object.freeze({
      kind: 'component' as const,
      targetId,
      displayName: component.displayNames.get(latestVersion) ?? targetId,
      availableVersions: versions.slice(0, MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS),
      availableVersionsTruncated:
        versions.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
    });
  });
}

function targetCandidateMatchesQuery(
  candidate: MaterializedTargetCandidate,
  query: string,
): boolean {
  const normalizedQuery = query.toLowerCase();
  if (candidate.kind === 'component') {
    return candidate.targetId.toLowerCase().includes(normalizedQuery)
      || candidate.displayName.toLowerCase().includes(normalizedQuery);
  }
  return [
    candidate.targetId,
    candidate.latestRelease.displayName,
    candidate.latestRelease.summary,
    candidate.workshopPackage.publisher?.currentDisplayName,
  ].some((value) => value?.toLowerCase().includes(normalizedQuery) === true);
}

function selectedTargetGraphNodes(
  manifest: MaterializedCardManifest,
  packageCandidates: readonly MaterializedPackageTargetCandidate[],
): SelectedResolutionNode[] {
  const rawNodes: SelectedResolutionNode[] = [
    ...manifest.components.map((component) => ({
      id: component.id,
      kind: 'component' as const,
      version: manifest.coreVersion,
      dependencies: component.dependencies,
      conflicts: component.conflicts,
    })),
    ...packageCandidates.map((candidate) => ({
      id: candidate.targetId,
      kind: candidate.workshopPackage.type,
      version: candidate.latestRelease.version,
      dependencies: candidate.latestRelease.dependencies,
      conflicts: candidate.latestRelease.conflicts,
    })),
  ];
  const knownIds = new Set(rawNodes.map(({ id }) => id));
  return rawNodes.map((node) => ({
    ...node,
    dependencies: Object.fromEntries(Object.entries(node.dependencies).filter(
      ([dependencyId]) => knownIds.has(dependencyId),
    )),
  }));
}

function knownCoreDependencyPath(
  targetId: string,
  manifests: readonly MaterializedCardManifest[],
  packageCandidates: readonly MaterializedPackageTargetCandidate[],
) {
  for (const manifest of [...manifests].sort((left, right) => (
    semver.rcompare(left.coreVersion, right.coreVersion)
  ))) {
    const nodes = selectedTargetGraphNodes(manifest, packageCandidates);
    if (!nodes.some(({ id }) => id === targetId)) continue;
    const path = findSelectedDependencyPathToCore(nodes, targetId);
    if (path === null) continue;
    return path.map(({ dependentId, dependencyId, range }) => ({
      declaredById: dependentId,
      targetId: dependencyId,
      range,
    }));
  }
  throw new TypeError('Registry target has no materialized dependency path to daoyuan.core');
}

/**
 * Creates a read-only projection over one already verified Registry generation.
 * The closure owns no persistence dependency and can therefore neither query
 * Neon nor fall back to an older request-time read model.
 */
export function createMaterializedRegistryQuery(
  snapshot: MaterializedRegistrySnapshot,
): MaterializedRegistryQuery {
  const packages = new Map<string, RegistryAvailablePackageV1>();
  const publishers = new Map<string, PublicPublisherDetailV1>();
  const directoryCandidates: DirectoryCandidate[] = [];

  for (const workshopPackage of snapshot.index.packages) {
    if (
      workshopPackage.availability
      !== registryPackageAvailabilitySchemaV1.enum.available
    ) continue;

    packages.set(workshopPackage.packageId, workshopPackage);
    if (workshopPackage.publisher !== null) {
      publishers.set(
        workshopPackage.publisher.publisherId,
        publicPublisherDetailSchemaV1.parse(workshopPackage.publisher),
      );
    }
    const latestRelease = latestAvailableRelease(workshopPackage);
    if (latestRelease === null) continue;
    directoryCandidates.push({
      package: workshopPackage,
      latestRelease,
      item: projectListItem(workshopPackage, latestRelease),
    });
  }
  directoryCandidates.sort(compareDirectoryCandidates);

  const packageTargetCandidates = directoryCandidates.map((candidate) => {
    const availableVersions = candidate.package.releases
      .filter((release): release is AvailableIndexRelease => (
        release.availability === registryReleaseAvailabilitySchemaV1.enum.available
      ))
      .map(({ version }) => version);
    return Object.freeze({
      kind: 'package' as const,
      targetId: candidate.package.packageId,
      workshopPackage: candidate.package,
      latestRelease: candidate.latestRelease,
      availableVersions: availableVersions.slice(
        0,
        MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
      ),
      availableVersionsTruncated:
        availableVersions.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
    });
  });
  const targetCandidates: MaterializedTargetCandidate[] = [
    ...componentTargetCandidates(snapshot.index.cardManifests),
    ...packageTargetCandidates,
  ];
  targetCandidates.sort((left, right) => (
    compareBinaryText(left.targetId, right.targetId)
  ));

  const requirePackage = (rawPackageId: string): RegistryAvailablePackageV1 => {
    const packageId = parsePackageId(rawPackageId);
    const workshopPackage = packages.get(packageId);
    if (!workshopPackage) throw registryNotFound('PACKAGE_NOT_FOUND');
    return workshopPackage;
  };

  const requirePublisher = (rawPublisherId: string): PublicPublisherDetailV1 => {
    const publisherId = parsePublisherId(rawPublisherId);
    const publisher = publishers.get(publisherId);
    if (!publisher) throw registryNotFound('PUBLISHER_NOT_FOUND');
    return publisher;
  };

  const history = (workshopPackage: RegistryAvailablePackageV1) => (
    materializedReleaseHistorySchemaV1.parse({
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      releases: workshopPackage.releases.map(releaseSummary),
    })
  );

  const latest = (workshopPackage: RegistryAvailablePackageV1) => {
    const release = latestAvailableRelease(workshopPackage);
    return release === null ? null : exactRelease(workshopPackage, release);
  };

  const packageSummary = (
    workshopPackage: RegistryAvailablePackageV1,
  ): MaterializedPackageSummaryV1 => {
    const release = latestAvailableRelease(workshopPackage);
    return materializedPackageSummarySchemaV1.parse({
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      publisher: publicPublisher(workshopPackage.publisher),
      latestRelease: release === null ? null : releaseSummary(release),
    });
  };

  const packageDetail = (
    workshopPackage: RegistryAvailablePackageV1,
  ): MaterializedPackageDetailV1 => materializedPackageDetailSchemaV1.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    latestRelease: latest(workshopPackage),
  });

  const exact = (
    workshopPackage: RegistryAvailablePackageV1,
    rawVersion: string,
  ): MaterializedExactReleaseV1 => {
    const version = parseVersion(rawVersion);
    const release = workshopPackage.releases.find((candidate) => (
      candidate.version === version
    ));
    if (!release) throw registryNotFound('RELEASE_NOT_FOUND');
    return exactRelease(workshopPackage, release);
  };

  const list = async (input: Readonly<{
    query: string | null;
    type: 'all' | 'dlc' | 'mod';
    cursor: string | null;
    limit: number;
    publisherId: string | null;
  }>): Promise<PackageListResponseDataV1> => {
    const cursorScope = {
      query: input.query,
      type: input.type,
      publisherId: input.publisherId,
    };
    const after = input.cursor === null
      ? null
      : await decodePackageListCursor(input.cursor, cursorScope);
    const selected = directoryCandidates.filter((candidate) => (
      (input.type === 'all' || candidate.package.type === input.type)
      && (
        input.publisherId === null
        || candidate.package.publisher?.publisherId === input.publisherId
      )
      && directoryCandidateMatchesQuery(candidate, input.query)
      && candidateIsAfterCursor(candidate, after)
    ));
    const page = selected.slice(0, input.limit);
    const last = page.at(-1);
    const nextCursor = selected.length > input.limit && last
      ? await encodePackageListCursor({
          latestPublishedAt: last.latestRelease.publishedAt,
          packageId: last.package.packageId,
        }, cursorScope)
      : null;
    return packageListResponseDataSchemaV1.parse({
      items: page.map(({ item }) => item),
      nextCursor,
    });
  };

  return Object.freeze({
    async listPackages(query) {
      const input = packageListQueryCodec.decode(query).data;
      return list({ ...input, publisherId: null });
    },

    getPublisher(rawPublisherId) {
      return requirePublisher(rawPublisherId);
    },

    async listPublisherPackages(rawPublisherId, query) {
      const publisher = requirePublisher(rawPublisherId);
      const input = publisherPackageListQueryCodec.decode(query).data;
      return list({
        ...input,
        type: 'mod',
        publisherId: publisher.publisherId,
      });
    },

    async getPublisherPage(rawPublisherId, query) {
      const publisher = requirePublisher(rawPublisherId);
      const input = publisherPackageListQueryCodec.decode(query).data;
      const result = await list({
        ...input,
        type: 'mod',
        publisherId: publisher.publisherId,
      });
      return materializedPublisherPageSchemaV1.parse({ publisher, packages: result });
    },

    getPackage(rawPackageId) {
      return packageDetail(requirePackage(rawPackageId));
    },

    getLatestRelease(rawPackageId) {
      return latest(requirePackage(rawPackageId));
    },

    getLatestPackagePage(rawPackageId) {
      const workshopPackage = requirePackage(rawPackageId);
      return materializedLatestPackagePageSchemaV1.parse({
        detail: packageDetail(workshopPackage),
        history: history(workshopPackage),
      });
    },

    getReleaseHistory(rawPackageId) {
      return history(requirePackage(rawPackageId));
    },

    getExactRelease(rawPackageId, rawVersion) {
      return exact(requirePackage(rawPackageId), rawVersion);
    },

    getExactReleasePage(rawPackageId, rawVersion) {
      const workshopPackage = requirePackage(rawPackageId);
      return materializedExactReleasePageSchemaV1.parse({
        package: packageSummary(workshopPackage),
        release: exact(workshopPackage, rawVersion),
        history: history(workshopPackage),
      });
    },

    async listTargets(query) {
      const input = registryTargetsQueryCodec.decode(query).data;
      const cursorScope = { query: input.query };
      const after = input.cursor === null
        ? null
        : await decodeRegistryTargetsCursor(input.cursor, cursorScope);
      const selected = targetCandidates.filter((candidate) => (
        (after === null || compareBinaryText(candidate.targetId, after.targetId) > 0)
        && targetCandidateMatchesQuery(candidate, input.query)
      ));
      const page = selected.slice(0, input.limit);
      const targets = page.map((candidate) => {
        const path = knownCoreDependencyPath(
          candidate.targetId,
          snapshot.index.cardManifests,
          packageTargetCandidates,
        );
        if (candidate.kind === 'component') {
          return {
            ...candidate,
            knownCoreDependencyPath: path,
          };
        }
        return {
          kind: candidate.kind,
          targetId: candidate.targetId,
          type: candidate.workshopPackage.type,
          latestRelease: {
            version: candidate.latestRelease.version,
            displayName: candidate.latestRelease.displayName,
            summary: candidate.latestRelease.summary,
            publishedAt: candidate.latestRelease.publishedAt,
          },
          publisher: publicPublisher(candidate.workshopPackage.publisher),
          availableVersions: candidate.availableVersions,
          availableVersionsTruncated: candidate.availableVersionsTruncated,
          knownCoreDependencyPath: path,
        };
      });
      const last = page.at(-1);
      const nextCursor = selected.length > input.limit && last
        ? await encodeRegistryTargetsCursor(
            { targetId: last.targetId },
            cursorScope,
          )
        : null;
      return registryTargetsResponseDataSchemaV1.parse({ targets, nextCursor });
    },
  });
}
