import { cardDlcs, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as Effect from 'effect/Effect';
import semver from 'semver';
import * as z from 'zod';
import { compareSearchRank } from '@daoyuan/search/ranking';
import { createSubstringSearchProvider } from '@daoyuan/search/substring';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { registryEntryCountKey } from '@daoyuan/domain/registry/release-document';

import {
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  builtinDlcNode,
  normalizeReleaseRelations,
  DAOYUAN_CORE_ID,
} from '@daoyuan/domain/resolution/historical-relations';

import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';
import {
  DEFAULT_PACKAGE_LIST_PAGE_SIZE,
  validatePackageType,
  validatePublisherProjection,
  addDescendingVersionIssues,
  addPackageListIssues,
  compareDirectoryOrder,
  directoryOrderKey,
  MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicPackageListItemSchemaV1,
  publicPublisherDetailSchemaV1,
  publicPublisherSummarySchemaV1,
  publicReleaseArtifactUrl,
  publicReleaseHistorySchemaV1,
  publicReleaseSummarySchemaV1,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
  registryTargetsResponseDataSchema,
  type PackageListQueryScopeV1,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicPackageListItemV1,
  type PublicThumbnailV1,
  type PublicPublisherDetailV1,
  type PublicPublisherSummaryV1,
  type PublicReleaseHistoryV1,
  type RegistryTarget,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseData,
} from './contracts';
import {
  decodePackageListCursor,
  decodeRegistryTargetsCursor,
  encodePackageListCursor,
  encodeRegistryTargetsCursor,
} from './cursor';
import { runPromise } from '@daoyuan/effect-kit/run';

import { findVisiblePackage, findVisibleRelease } from './visible-release';
import { RegistryPackageNotFound, RegistryReleaseNotFound, WorkshopRegistryError } from './errors';

import {
  registryVisibleRelease,
  registryArtifactIdentitySchemaV1,
  registryReleaseAvailabilitySchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import { REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE } from '@daoyuan/domain/registry/snapshot-limits';
import { registryContentBaseUrlSchema, registryContentUrl } from '@daoyuan/domain/registry/authority';
import type {
  RegistryAvailablePackageReleaseV6,
  RegistryAvailablePackageV6,
  RegistryIndex,
  RegistryReleaseAvailability,
} from '@daoyuan/domain/registry/snapshot';
import { compareBinaryText } from '@daoyuan/schema/text';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';

function addPackageIdentityIssues(
  value: Readonly<{
    packageId: string;
    type: WorkshopPackageType;
    publisher: PublicPublisherSummaryV1 | null;
  }>,
  context: z.RefinementCtx,
): void {
  validatePackageType(value, context);
  validatePublisherProjection(value, context);
}

type ReleaseSummaryLike = Readonly<{
  version: string;
  displayName: string;
  summary: string;
  tags: RegistryAvailablePackageReleaseV6['tags'];
  publishedAt: string;
  availability: RegistryReleaseAvailability;
}>;

function releaseSummariesMatch(
  left: ReleaseSummaryLike,
  right: ReleaseSummaryLike,
): boolean {
  return left.version === right.version
    && left.displayName === right.displayName
    && left.summary === right.summary
    && left.tags.length === right.tags.length
    && left.tags.every((tag, index) => right.tags[index] === tag)
    && left.publishedAt === right.publishedAt
    && left.availability === right.availability;
}

function addLatestReleaseHistoryIssues(
  latestRelease: ReleaseSummaryLike | null,
  history: z.infer<typeof consumerReleaseHistorySchemaV1>,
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

const ConsumerDirectoryPageSchemaVersion = 1 as const;
const ConsumerPublisherPageSchemaVersion = 1 as const;
const ConsumerPackagePageSchemaVersion = 1 as const;
const ConsumerExactReleasePageSchemaVersion = 1 as const;
const CONSUMER_DIRECTORY_MAX_PAGE_SIZE = DEFAULT_PACKAGE_LIST_PAGE_SIZE;
const CONSUMER_DIRECTORY_RECENT_VERSION_LIMIT = 3;

const consumerRecentAvailableVersionsSchemaV1 = z.array(packageVersionSchema)
  .min(1)
  .max(CONSUMER_DIRECTORY_RECENT_VERSION_LIMIT)
  .superRefine((versions, context) => addDescendingVersionIssues(versions, (version) => version, context));

const consumerDirectoryItemSchemaV1 = z.intersection(
  publicPackageListItemSchemaV1,
  z.object({
    recentAvailableVersions: consumerRecentAvailableVersionsSchemaV1,
  }),
).superRefine((item, context) => {
  if (item.latestRelease.version !== item.recentAvailableVersions[0]) {
    context.addIssue({
      code: 'custom',
      path: ['recentAvailableVersions', 0],
      message: 'The latest release must head the recent available version list',
    });
  }
});

const consumerDirectoryPageSchemaV1 = z.object({
  items: z.array(consumerDirectoryItemSchemaV1)
    .max(CONSUMER_DIRECTORY_MAX_PAGE_SIZE)
    .superRefine(addPackageListIssues),
  nextCursor: packageListResponseDataSchemaV1.shape.nextCursor,
});

const consumerPublisherPageSchemaV1 = z.object({
  publisher: publicPublisherDetailSchemaV1,
  packages: consumerDirectoryPageSchemaV1,
}).superRefine((page, context) => {
  page.packages.items.forEach((item, index) => {
    if (item.publisher?.publisherId === page.publisher.publisherId) return;
    context.addIssue({
      code: 'custom',
      path: ['packages', 'items', index, 'publisher'],
      message: 'Publisher page packages must belong to the selected publisher',
    });
  });
});

/**
 * Consumer page v1 counts. `script` is additive like `openingPresets`: a
 * missing count is zero because producers before script presentation rejected
 * script releases instead of projecting them.
 */
const consumerReleaseContentCountsSchemaV1 = z.object({
  worldbook: z.number().int().nonnegative().safe(),
  character: z.number().int().nonnegative().safe(),
  regex: z.number().int().nonnegative().safe(),
  script: z.number().int().nonnegative().safe().optional().default(0),
  openingPresets: z.number().int().nonnegative().safe().optional().default(0),
  styles: z.number().int().nonnegative().safe(),
  assets: z.number().int().nonnegative().safe(),
});

const consumerReleaseRelationCountsSchemaV1 = z.object({
  dependencies: z.number().int().nonnegative().safe(),
  conflicts: z.number().int().nonnegative().safe(),
});

const consumerArtifactIdentitySchemaV1 = z.object({
  ...registryArtifactIdentitySchemaV1.shape,
});

const consumerReleaseHistorySchemaV1 = z.object({
  ...publicReleaseHistorySchemaV1.shape,
  releases: publicReleaseHistorySchemaV1.shape.releases.max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine(validatePackageType);

const consumerAvailableReleaseSummarySchemaV1 = z.object({
  ...publicReleaseSummarySchemaV1.shape,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
});

const consumerExactReleaseCommonShapeV1 = {
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  ...publicReleaseSummarySchemaV1.shape,
  contentCounts: consumerReleaseContentCountsSchemaV1,
  relationCounts: consumerReleaseRelationCountsSchemaV1,
  relations: boundedReleaseRelationsSchemaV1,
  artifact: consumerArtifactIdentitySchemaV1,
} as const;

function addConsumerExactReleaseIssues(
  value: Readonly<{
    packageId: string;
    type: WorkshopPackageType;
    publisher: PublicPublisherSummaryV1 | null;
    relationCounts: Readonly<{ dependencies: number; conflicts: number }>;
    relations: Readonly<{ totalCount: number }>;
  }>,
  context: z.RefinementCtx,
): void {
  addPackageIdentityIssues(value, context);
  if (
    value.relationCounts.dependencies + value.relationCounts.conflicts
    !== value.relations.totalCount
  ) {
    context.addIssue({
      code: 'custom',
      path: ['relationCounts'],
      message: 'Release relation counts must match the bounded relation projection',
    });
  }
}

const consumerAvailableExactReleaseSchemaV1 = z.object({
  ...consumerExactReleaseCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
}).superRefine(addConsumerExactReleaseIssues);

const consumerYankedExactReleaseSchemaV1 = z.object({
  ...consumerExactReleaseCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
}).superRefine(addConsumerExactReleaseIssues);

const consumerExactReleaseSchemaV1 = z.union([
  consumerAvailableExactReleaseSchemaV1,
  consumerYankedExactReleaseSchemaV1,
]);

const consumerPackageSummarySchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: consumerAvailableReleaseSummarySchemaV1.nullable(),
}).superRefine(addPackageIdentityIssues);

const consumerPackageDetailSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: consumerAvailableExactReleaseSchemaV1.nullable(),
}).superRefine((detail, context) => {
  addPackageIdentityIssues(detail, context);
  const latest = detail.latestRelease;
  if (latest && (latest.packageId !== detail.packageId || latest.type !== detail.type)) {
    context.addIssue({
      code: 'custom',
      path: ['latestRelease'],
      message: 'Latest release must belong to the consumer package detail',
    });
  }
});

const consumerPackagePageSchemaV1 = z.object({
  detail: consumerPackageDetailSchemaV1,
  history: consumerReleaseHistorySchemaV1,
}).superRefine((page, context) => {
  if (
    page.detail.packageId !== page.history.packageId
    || page.detail.type !== page.history.type
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Consumer package projections must share one package identity',
    });
  }
  addLatestReleaseHistoryIssues(
    page.detail.latestRelease,
    page.history,
    context,
    ['detail', 'latestRelease'],
  );
});

const consumerExactReleasePageSchemaV1 = z.object({
  package: consumerPackageSummarySchemaV1,
  release: consumerExactReleaseSchemaV1,
  history: consumerReleaseHistorySchemaV1,
}).superRefine((page, context) => {
  if (
    page.package.packageId !== page.release.packageId
    || page.package.packageId !== page.history.packageId
    || page.package.type !== page.release.type
    || page.package.type !== page.history.type
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Consumer exact release projections must share one package identity',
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
      message: 'Consumer exact release must match its history projection',
    });
  }
});

export const consumerDirectoryPageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ConsumerDirectoryPageSchemaVersion,
  dataSchema: consumerDirectoryPageSchemaV1,
});
export const consumerPublisherPageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ConsumerPublisherPageSchemaVersion,
  dataSchema: consumerPublisherPageSchemaV1,
});
export const consumerPackagePageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ConsumerPackagePageSchemaVersion,
  dataSchema: consumerPackagePageSchemaV1,
});
export const consumerExactReleasePageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: ConsumerExactReleasePageSchemaVersion,
  dataSchema: consumerExactReleasePageSchemaV1,
});

export type ConsumerDirectoryItemV1 = z.infer<
  typeof consumerDirectoryItemSchemaV1
>;
export type ConsumerExactReleaseV1 = z.infer<
  typeof consumerExactReleaseSchemaV1
>;
export type ConsumerDirectoryPageV1 = z.infer<
  typeof consumerDirectoryPageSchemaV1
>;
export type ConsumerPublisherPageV1 = z.infer<
  typeof consumerPublisherPageSchemaV1
>;
export type ConsumerPackagePageV1 = z.infer<
  typeof consumerPackagePageSchemaV1
>;
export type ConsumerExactReleasePageV1 = z.infer<
  typeof consumerExactReleasePageSchemaV1
>;

type ConsumerPackageSummaryV1 = z.infer<typeof consumerPackageSummarySchemaV1>;

/** One package of the public directory, as an inventory of its pages needs it. */
export type DirectoryPackage = Readonly<{
  packageId: string;
  /** The publisher whose page lists the package; null for a built-in one. */
  publisherId: string | null;
  latestPublishedAt: string;
}>;

/** What one in-page directory lists: a type and tag of the whole catalog, or one publisher's works. */
export type ConsumerCollectionScope =
  | Readonly<Pick<PackageListQueryScopeV1, 'type' | 'tag'>>
  | Readonly<{ publisherId: string }>;

export type PublicIndexQuery = Readonly<{
  /** Every package the directory lists, in its order and from this one generation. */
  listDirectory: () => readonly DirectoryPackage[];
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getPublisher: (publisherId: string) => PublicPublisherDetailV1;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  getPackage: (packageId: string) => ConsumerPackageSummaryV1;
  getReleaseHistory: (packageId: string) => PublicReleaseHistoryV1;
  getConsumerDirectoryPage: (
    query: PackageListQueryV1,
  ) => Promise<ConsumerDirectoryPageV1>;
  getConsumerPublisherPage: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<ConsumerPublisherPageV1>;
  /** The whole scope the directory and publisher pages read in parts, in the same order. */
  getConsumerCollection: (scope: ConsumerCollectionScope) => readonly ConsumerDirectoryItemV1[];
  /** The cover the directory shows for a package; null without one, or when the directory does not list it. */
  getPackageCover: (packageId: string) => PublicThumbnailV1 | null;
  /** The name the directory shows for a package; null when it does not list it. */
  getPackageName: (packageId: string) => string | null;
  /** Neither page is validated or copied here; `consumerPackagePageCodec` and `consumerExactReleasePageCodec` do both. */
  getConsumerPackagePage: (packageId: string) => ConsumerPackagePageV1;
  getConsumerExactReleasePage: (
    packageId: string,
    version: string,
  ) => ConsumerExactReleasePageV1;
  listTargets: (
    query: RegistryTargetsQueryV1,
  ) => Promise<RegistryTargetsResponseData>;
}>;

type AvailableIndexRelease = Extract<
  RegistryAvailablePackageReleaseV6,
  Readonly<{ availability: 'available' }>
>;

type DirectoryCandidate = Readonly<{
  order: ReturnType<typeof directoryOrderKey>;
  package: RegistryAvailablePackageV6;
  latestRelease: AvailableIndexRelease;
}>;

function publisherNotFound(): WorkshopRegistryError {
  return new WorkshopRegistryError('PUBLISHER_NOT_FOUND', 'publisher not found');
}

function parsePublisherId(value: string): string {
  const parsed = publisherIdSchema.safeParse(value);
  if (!parsed.success) throw publisherNotFound();
  return parsed.data;
}

function publicPublisher(
  publisher: RegistryAvailablePackageV6['publisher'],
): PublicPublisherSummaryV1 | null {
  return publisher === null
    ? null
    : {
        publisherId: publisher.publisherId,
        currentDisplayName: publisher.currentDisplayName,
        currentAvatarUrl: publisher.currentAvatarUrl,
      };
}

function releaseSummary<Release extends RegistryAvailablePackageReleaseV6>(release: Release) {
  return {
    version: release.version,
    displayName: release.displayName,
    summary: release.summary,
    tags: [...release.tags],
    publishedAt: release.publishedAt,
    availability: release.availability as Release['availability'],
  };
}

/** How many entries of each current kind a release contains. */
export function releaseEntryCounts(release: RegistryAvailablePackageReleaseV6) {
  const kinds = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
  return Object.fromEntries(kinds.map((kind) => (
    [kind, release.counts[registryEntryCountKey(kind)]]
  ))) as Record<typeof kinds[number], number>;
}

function consumerExactRelease<Release extends RegistryAvailablePackageReleaseV6>(
  workshopPackage: RegistryAvailablePackageV6,
  release: Release,
) {
  // A release whose download path exceeds the public limit cannot be offered.
  publicReleaseArtifactUrl({ packageId: workshopPackage.packageId, ...release });
  return {
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    ...releaseSummary(release),
    contentCounts: {
      ...releaseEntryCounts(release),
      openingPresets: release.counts.openingPresets,
      styles: release.counts.styles,
      assets: release.counts.assets,
    },
    relationCounts: {
      dependencies: release.counts.dependencies,
      conflicts: release.counts.conflicts,
    },
    relations: projectBoundedReleaseRelations(release.dependencies, release.conflicts),
    artifact: {
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
      mediaType: release.artifact.mediaType,
    },
  };
}

/** A release's cover at its public URL; null for a release without one. */
export function publicThumbnail(
  thumbnail: RegistryAvailablePackageReleaseV6['thumbnail'],
  contentBaseUrl: string,
): PublicThumbnailV1 | null {
  if (thumbnail === null) return null;
  const url = registryContentUrl(contentBaseUrl, thumbnail.pathname);
  if (url === null) {
    throw new TypeError('Registry thumbnail escaped its authenticated content origin');
  }
  return { url, width: thumbnail.width, height: thumbnail.height, blurDataURL: thumbnail.blurDataURL };
}

function projectListItem(
  workshopPackage: RegistryAvailablePackageV6,
  release: DirectoryCandidate['latestRelease'],
  contentBaseUrl: string,
): PublicPackageListItemV1 {
  return publicPackageListItemSchemaV1.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    latestRelease: {
      version: release.version, displayName: release.displayName, summary: release.summary,
      tags: [...release.tags], publishedAt: release.publishedAt,
    },
    publisher: publicPublisher(workshopPackage.publisher),
    thumbnail: publicThumbnail(release.thumbnail, contentBaseUrl),
  });
}

function projectConsumerDirectoryItem(
  candidate: DirectoryCandidate,
  contentBaseUrl: string,
): ConsumerDirectoryItemV1 {
  const recentAvailableVersions = candidate.package.releases
    .filter((release): release is AvailableIndexRelease => (
      release.availability === registryReleaseAvailabilitySchemaV1.enum.available
    ))
    .slice(0, CONSUMER_DIRECTORY_RECENT_VERSION_LIMIT)
    .map(({ version }) => version);
  return {
    ...projectListItem(candidate.package, candidate.latestRelease, contentBaseUrl),
    recentAvailableVersions,
  };
}

/** Shared metadata matching for the signed index and browser entry-search results. */
export function publicPackageMatchesQuery(
  item: Pick<PublicPackageListItemV1, 'packageId' | 'latestRelease' | 'publisher'>,
  query: string,
): boolean {
  return anyTextMatches([
    item.packageId,
    item.latestRelease.displayName,
    item.latestRelease.summary,
    item.publisher?.currentDisplayName,
  ], query);
}

function anyTextMatches(texts: readonly (string | undefined)[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  return texts.some((text) => text?.toLowerCase().includes(needle) === true);
}

function directoryCandidateMatchesQuery(
  candidate: DirectoryCandidate,
  query: string | null,
): boolean {
  if (query === null) return true;
  return publicPackageMatchesQuery({
    packageId: candidate.package.packageId,
    latestRelease: candidate.latestRelease,
    publisher: candidate.package.publisher,
  }, query);
}

const WORKSHOP_REGISTRY_SEARCH_MATCH_TIER = Object.freeze({
  substring: 0,
} as const);

/** The fixed card root, at every exact card version the Index publishes. */
type MaterializedCoreTargetCandidate = Readonly<{
  kind: 'core';
  targetId: typeof DAOYUAN_CORE_ID;
  availableVersions: readonly string[];
  availableVersionsTruncated: boolean;
}>;

type MaterializedPackageTargetCandidate = Omit<Extract<RegistryTarget, { kind: 'package' }>, 'knownCoreDependencyPath'> & {
  dependencies: ReturnType<typeof normalizeReleaseRelations>['dependencies'];
};

function builtinTargets(index: RegistryIndex): MaterializedPackageTargetCandidate[] {
  const targets = new Map<string, MaterializedPackageTargetCandidate>();
  for (const card of [...index.cardManifests].sort((a, b) => semver.rcompare(a.coreVersion, b.coreVersion))) {
    for (const { packageId, displayName } of cardDlcs(card.coreVersion)) {
      const existing = targets.get(packageId);
      if (existing) {
        if (existing.availableVersions.length < MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS) existing.availableVersions.push(card.coreVersion);
        else existing.availableVersionsTruncated = true;
      } else {
        targets.set(packageId, {
          kind: 'package', type: 'dlc', targetId: packageId, publisher: null,
          availableVersions: [card.coreVersion], availableVersionsTruncated: false,
          latestRelease: { version: card.coreVersion, displayName },
          dependencies: builtinDlcNode(packageId, card.coreVersion).dependencies,
        });
      }
    }
  }
  return [...targets.values()];
}

/** A relation target of the active model: the core or a package, never a card component. */
type MaterializedTargetCandidate =
  | MaterializedCoreTargetCandidate
  | MaterializedPackageTargetCandidate;

/**
 * The core is offered at the core versions of the Index's card manifests.
 * An Index without a card manifest has no core to name.
 */
function coreTargetCandidates(index: RegistryIndex): MaterializedCoreTargetCandidate[] {
  const versions = index.cardManifests.map(({ coreVersion }) => coreVersion).sort(semver.rcompare);
  if (versions.length === 0) return [];
  return [Object.freeze({
    kind: 'core' as const,
    targetId: DAOYUAN_CORE_ID,
    availableVersions: versions.slice(0, MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS),
    availableVersionsTruncated: versions.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
  })];
}

function targetCandidateMatchesQuery(
  candidate: MaterializedTargetCandidate,
  query: string,
): boolean {
  // The core has no text but its ID: card components and their names are
  // not targets, so they find nothing.
  const texts = candidate.kind === 'core'
    ? [candidate.targetId]
    : [
        candidate.targetId,
        candidate.latestRelease.displayName,
        'summary' in candidate.latestRelease ? candidate.latestRelease.summary : undefined,
        candidate.publisher?.currentDisplayName,
      ];
  return anyTextMatches(texts, query);
}

type KnownCoreDependencyStep = Readonly<{
  declaredById: string;
  targetId: string;
  range: string;
}>;
type KnownCoreDependencyPath = readonly KnownCoreDependencyStep[];

function compareKnownCoreDependencySteps(
  left: KnownCoreDependencyStep,
  right: KnownCoreDependencyStep,
): number {
  return compareBinaryText(left.targetId, right.targetId)
    || compareBinaryText(left.range, right.range);
}

/**
 * Index only the next hop of each shortest path to the core, sharing
 * suffixes. Only the core and packages are nodes, and the core declares
 * nothing. Each package contributes the relations of its latest available
 * release. The path is a search hint. Preview rechecks all constraints
 * against the selected card before proposing an installation.
 */
function knownCorePaths(
  hasCore: boolean,
  packages: readonly MaterializedPackageTargetCandidate[],
) {
  const nextHop = new Map<string, KnownCoreDependencyStep | null>();
  if (!hasCore) return nextHop;

  const dependents = new Map<string, KnownCoreDependencyStep[]>();
  for (const pkg of packages) {
    for (const { targetId, range } of pkg.dependencies) {
      const step = { declaredById: pkg.targetId, targetId, range };
      const existing = dependents.get(targetId);
      if (existing) existing.push(step);
      else dependents.set(targetId, [step]);
    }
  }

  // Unknown targets cannot enter the queue. A layer only considers nodes
  // absent from earlier layers, so every candidate edge is a shortest hop.
  nextHop.set(DAOYUAN_CORE_ID, null);
  let layer: string[] = [DAOYUAN_CORE_ID];
  while (layer.length > 0) {
    const next = new Map<string, KnownCoreDependencyStep>();
    for (const id of layer) {
      for (const step of dependents.get(id) ?? []) {
        if (nextHop.has(step.declaredById)) continue;
        const best = next.get(step.declaredById);
        // From the same dependent, declarations first differ at targetId,
        // then at range when several constraints name one node. That first
        // hop therefore decides the full declaration-list tie, regardless
        // of the rest of either path.
        if (!best || compareKnownCoreDependencySteps(step, best) < 0) {
          next.set(step.declaredById, step);
        }
      }
    }
    for (const [id, step] of next) nextHop.set(id, step);
    layer = [...next.keys()];
  }
  return nextHop;
}

function indexLookups(index: RegistryIndex) {
  let publishers: Map<string, NonNullable<RegistryAvailablePackageV6['publisher']>> | undefined;
  const getPublisher = (publisherId: string) => {
    if (!publishers) {
      publishers = new Map();
      for (const pkg of index.packages) {
        if (pkg.availability === 'available' && pkg.publisher) publishers.set(pkg.publisher.publisherId, pkg.publisher);
      }
    }
    return publishers.get(publisherId);
  };

  let directoryCandidates: DirectoryCandidate[] | undefined;
  const getDirectoryCandidates = (): DirectoryCandidate[] => {
    directoryCandidates ??= index.packages.flatMap((workshopPackage) => {
      if (workshopPackage.availability !== 'available') return [];
      const latestRelease = registryVisibleRelease(workshopPackage);
      return latestRelease === null ? [] : [{ package: workshopPackage, latestRelease, order: directoryOrderKey(workshopPackage.packageId, latestRelease.publishedAt) }];
    }).sort((left, right) => compareDirectoryOrder(left.order, right.order));
    return directoryCandidates;
  };
  // Resolver targets and each target's known-core dependency path are pure
  // functions of this generation: derive them once, not on every read.
  let targetState: Readonly<{
    candidates: readonly MaterializedTargetCandidate[];
    hops: () => ReturnType<typeof knownCorePaths>;
    paths: Map<string, KnownCoreDependencyPath | null>;
  }> | undefined;
  const getTargetState = () => {
    if (targetState === undefined) {
      const packageCandidates = getDirectoryCandidates().map((candidate): MaterializedPackageTargetCandidate => {
        const availableVersions = candidate.package.releases
          .filter((release): release is AvailableIndexRelease => (
            release.availability === registryReleaseAvailabilitySchemaV1.enum.available
          ))
          .map(({ version }) => version);
        const relations = index.cardManifests.map(card => normalizeReleaseRelations(candidate.latestRelease, card))
          .find(projected => !projected.ineligibleComponentIds.length);
        return Object.freeze({
          kind: 'package' as const,
          targetId: candidate.package.packageId,
          type: candidate.package.type,
          publisher: publicPublisher(candidate.package.publisher),
          latestRelease: releaseSummary(candidate.latestRelease),
          dependencies: relations?.dependencies ?? [],
          availableVersions: availableVersions.slice(0, MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS),
          availableVersionsTruncated: availableVersions.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
        });
      });
      packageCandidates.push(...builtinTargets(index));
      const coreCandidates = coreTargetCandidates(index);
      const candidates: MaterializedTargetCandidate[] = [
        ...coreCandidates,
        ...packageCandidates,
      ];
      candidates.sort((left, right) => compareBinaryText(left.targetId, right.targetId));
      let hops: ReturnType<typeof knownCorePaths> | undefined;
      targetState = Object.freeze({
        candidates,
        hops: () => hops ??= knownCorePaths(coreCandidates.length > 0, packageCandidates),
        paths: new Map(),
      });
    }
    return targetState;
  };
  const getKnownCoreDependencyPath = (targetId: string) => {
    const state = getTargetState();
    const cached = state.paths.get(targetId);
    if (cached !== undefined) return cached;
    const hops = state.hops();
    let step = hops.get(targetId);
    if (step === undefined) {
      state.paths.set(targetId, null);
      return null;
    }
    const path: KnownCoreDependencyStep[] = [];
    while (step) {
      path.push(step);
      step = hops.get(step.targetId);
    }
    state.paths.set(targetId, path);
    return path;
  };
  // This provider is scoped to this already verified, pinned Registry Index
  // closure. Replacing the Registry generation replaces the entire query and
  // therefore its provider identity without adding a second wire contract.
  const directorySearchProvider = createSubstringSearchProvider({
    provider: 'substring',
    search: (query: string) => getDirectoryCandidates()
      .filter((candidate) => directoryCandidateMatchesQuery(candidate, query))
      .map((candidate) => ({
        key: candidate.package.packageId,
        matchTier: WORKSHOP_REGISTRY_SEARCH_MATCH_TIER.substring,
        score: 0,
      })),
  });

  return { getPublisher, getDirectoryCandidates, getTargetState, getKnownCoreDependencyPath, directorySearchProvider };
}

// Lookups are rebuilt once per generation and isolate, never carried across
// generations. On the production Index (237 packages) the first directory,
// search and targets reads cost about 0.7, 0.4 and 1.7 ms more than warm ones,
// and about 7 ms for targets at eight times the packages, against 150-180 ms
// to verify and decode the generation itself. Reusing unchanged candidates
// would not pay for proving them unchanged.
const queriesByIndex = new WeakMap<RegistryIndex, {
  origin: string;
  query: PublicIndexQuery;
  lookups: ReturnType<typeof indexLookups>;
}>();

/**
 * Creates a read-only projection over one already verified Registry generation.
 * The closure owns no persistence dependency and can therefore neither query
 * Neon nor fall back to an older request-time read model.
 */
export function createPublicIndexQuery(
  index: RegistryIndex,
  contentBaseUrl: string,
): PublicIndexQuery {
  const cached = queriesByIndex.get(index);
  if (cached && cached.origin === contentBaseUrl) return cached.query;
  const authenticatedContentBaseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const lookups = cached?.lookups ?? indexLookups(index);
  const { getPublisher, getDirectoryCandidates, getTargetState, getKnownCoreDependencyPath, directorySearchProvider } = lookups;
  const requirePackage = (rawPackageId: string): RegistryAvailablePackageV6 => {
    const workshopPackage = findVisiblePackage(index, rawPackageId);
    if (workshopPackage === null) throw new RegistryPackageNotFound();
    return workshopPackage;
  };

  /** The release the directory shows for a package. */
  const directoryRelease = (rawPackageId: string) => {
    const workshopPackage = findVisiblePackage(index, rawPackageId);
    return workshopPackage && registryVisibleRelease(workshopPackage);
  };

  const requirePublisher = (rawPublisherId: string): PublicPublisherDetailV1 => {
    const publisherId = parsePublisherId(rawPublisherId);
    const publisher = getPublisher(publisherId);
    if (!publisher) throw publisherNotFound();
    return { publisherId, currentDisplayName: publisher.currentDisplayName, currentAvatarUrl: publisher.currentAvatarUrl };
  };

  const history = (workshopPackage: RegistryAvailablePackageV6) => ({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    releases: workshopPackage.releases.map(releaseSummary),
  });

  const consumerPackageSummary = (
    workshopPackage: RegistryAvailablePackageV6,
  ): ConsumerPackageSummaryV1 => {
    const release = registryVisibleRelease(workshopPackage);
    return {
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      publisher: publicPublisher(workshopPackage.publisher),
      latestRelease: release === null ? null : releaseSummary(release),
    };
  };

  const consumerPackageDetail = (
    workshopPackage: RegistryAvailablePackageV6,
  ) => {
    const release = registryVisibleRelease(workshopPackage);
    return {
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      publisher: publicPublisher(workshopPackage.publisher),
      latestRelease: release === null
        ? null
        : consumerExactRelease(workshopPackage, release),
    };
  };

  type DirectoryListInput = Readonly<{
    query: string | null;
    type: 'all' | WorkshopPackageType;
    tag: RegistryAvailablePackageReleaseV6['tags'][number] | null;
    cursor: string | null;
    limit: number;
    publisherId: string | null;
  }>;

  const candidateInScope = (
    candidate: DirectoryCandidate,
    { type, tag, publisherId }: Pick<DirectoryListInput, 'type' | 'tag' | 'publisherId'>,
  ): boolean => (
    (type === 'all' || candidate.package.type === type)
    && (tag === null || candidate.latestRelease.tags.includes(tag))
    && (publisherId === null || candidate.package.publisher?.publisherId === publisherId)
  );

  const searchDirectory = (query: string) => Effect.tryPromise({
    try: (signal) => directorySearchProvider.search(query, signal),
    catch: (cause) => cause,
  }).pipe(Effect.flatMap((outcome) => (
    outcome.status === 'success'
      ? Effect.succeed(new Set(
        [...outcome.hits]
          .sort(compareSearchRank)
          .map((hit) => hit.key),
      ))
      : Effect.fail(new WorkshopRegistryError(
        'REGISTRY_UNAVAILABLE',
        'public Registry search is unavailable',
      ))
  )));

  const selectDirectoryPage = Effect.fn('registry.public-index.select-directory-page')(function* (
    input: DirectoryListInput,
  ) {
    const cursorScope = {
      query: input.query,
      type: input.type,
      tag: input.tag,
      publisherId: input.publisherId,
    };
    const after = input.cursor === null
      ? null
      : yield* decodePackageListCursor(input.cursor, cursorScope);
    const afterOrder = after === null ? null : directoryOrderKey(after.packageId, after.latestPublishedAt);
    const searchKeys = input.query === null
      ? null
      : yield* searchDirectory(input.query);
    const selected: DirectoryCandidate[] = [];
    for (const candidate of getDirectoryCandidates()) {
      if (
        candidateInScope(candidate, input)
        && (searchKeys === null || searchKeys.has(candidate.package.packageId))
        && (afterOrder === null || compareDirectoryOrder(candidate.order, afterOrder) > 0)
      ) {
        selected.push(candidate);
        if (selected.length > input.limit) break;
      }
    }
    const page = selected.slice(0, input.limit);
    const last = page.at(-1);
    const nextCursor = selected.length > input.limit && last
      ? yield* encodePackageListCursor({
          latestPublishedAt: last.latestRelease.publishedAt,
          packageId: last.package.packageId,
        }, cursorScope)
      : null;
    return Object.freeze({ page, nextCursor });
  });

  const list = (input: DirectoryListInput): Effect.Effect<PackageListResponseDataV1, unknown> => (
    selectDirectoryPage(input).pipe(Effect.map(({ page, nextCursor }) => packageListResponseDataSchemaV1.parse({
      items: page.map((candidate) => projectListItem(
        candidate.package, candidate.latestRelease, authenticatedContentBaseUrl,
      )),
      nextCursor,
    })))
  );

  const directoryItems = new WeakMap<DirectoryCandidate, ConsumerDirectoryItemV1>();
  const directoryItem = (candidate: DirectoryCandidate): ConsumerDirectoryItemV1 => {
    let item = directoryItems.get(candidate);
    if (!item) {
      item = deepFreeze(projectConsumerDirectoryItem(candidate, authenticatedContentBaseUrl));
      directoryItems.set(candidate, item);
    }
    return item;
  };
  const consumerList = (input: DirectoryListInput): Effect.Effect<ConsumerDirectoryPageV1, unknown> => (
    selectDirectoryPage({
      ...input,
      limit: Math.min(input.limit, CONSUMER_DIRECTORY_MAX_PAGE_SIZE),
    }).pipe(Effect.map(({ page, nextCursor }) => ({ items: page.map(directoryItem), nextCursor })))
  );

  const listTargets = Effect.fn('registry.public-index.list-targets')(function* (query: RegistryTargetsQueryV1) {
    const input = registryTargetsQueryCodec.decode(query).data;
    const cursorScope = { query: input.query };
    const after = input.cursor === null
      ? null
      : yield* decodeRegistryTargetsCursor(input.cursor, cursorScope);
    const selected: { candidate: MaterializedTargetCandidate; path: KnownCoreDependencyPath }[] = [];
    for (const candidate of getTargetState().candidates) {
      if (
        (after !== null && compareBinaryText(candidate.targetId, after.targetId) <= 0)
        || !targetCandidateMatchesQuery(candidate, input.query)
      ) continue;
      const path = getKnownCoreDependencyPath(candidate.targetId);
      if (path === null) continue;
      selected.push({ candidate, path });
      if (selected.length > input.limit) break;
    }
    const page = selected.slice(0, input.limit);
    const targets = page.map(({ candidate, path }) => {
      if (candidate.kind === 'core') {
        return {
          ...candidate,
          knownCoreDependencyPath: path,
        };
      }
      const { dependencies: _dependencies, ...target } = candidate;
      return { ...target, knownCoreDependencyPath: path };
    });
    const last = page.at(-1)?.candidate;
    const nextCursor = selected.length > input.limit && last
      ? yield* encodeRegistryTargetsCursor(
          { targetId: last.targetId },
          cursorScope,
        )
      : null;
    return registryTargetsResponseDataSchema.parse({ targets, nextCursor });
  });

  const query: PublicIndexQuery = Object.freeze({
    listDirectory: () => getDirectoryCandidates().map(({ package: { packageId, publisher }, latestRelease }) => ({
      packageId,
      publisherId: publisher?.publisherId ?? null,
      latestPublishedAt: latestRelease.publishedAt,
    })),

    listPackages: (query) => runPromise(Effect.suspend(() => {
      const input = packageListQueryCodec.decode(query).data;
      return list({ ...input, publisherId: null });
    })),

    getPublisher(rawPublisherId) {
      return requirePublisher(rawPublisherId);
    },

    listPublisherPackages: (rawPublisherId, query) => runPromise(Effect.suspend(() => {
      const publisher = requirePublisher(rawPublisherId);
      const input = publisherPackageListQueryCodec.decode(query).data;
      return list({
        ...input,
        type: 'mod',
        tag: null,
        publisherId: publisher.publisherId,
      });
    })),

    getPackage(rawPackageId) {
      return consumerPackageSummary(requirePackage(rawPackageId));
    },

    getReleaseHistory(rawPackageId) {
      // The public history route sends this value without another parse.
      return consumerReleaseHistorySchemaV1.parse(history(requirePackage(rawPackageId)));
    },

    getConsumerDirectoryPage: (query) => runPromise(Effect.suspend(() => {
      const input = packageListQueryCodec.decode(query).data;
      return consumerList({ ...input, publisherId: null });
    })),

    getConsumerPublisherPage: (rawPublisherId, query) => runPromise(Effect.suspend(() => {
      const publisher = requirePublisher(rawPublisherId);
      const input = publisherPackageListQueryCodec.decode(query).data;
      return consumerList({
        ...input,
        type: 'mod',
        tag: null,
        publisherId: publisher.publisherId,
      }).pipe(Effect.map((packages) => ({ publisher, packages })));
    })),

    getConsumerCollection(scope) {
      const selected = 'publisherId' in scope
        ? { type: 'mod' as const, tag: null, publisherId: requirePublisher(scope.publisherId).publisherId }
        : { ...scope, publisherId: null };
      return getDirectoryCandidates()
        .filter((candidate) => candidateInScope(candidate, selected))
        .map(directoryItem);
    },

    getPackageCover(rawPackageId) {
      const release = directoryRelease(rawPackageId);
      return release ? publicThumbnail(release.thumbnail, authenticatedContentBaseUrl) : null;
    },

    getPackageName(rawPackageId) {
      return directoryRelease(rawPackageId)?.displayName ?? null;
    },

    getConsumerPackagePage(rawPackageId) {
      const workshopPackage = requirePackage(rawPackageId);
      return { detail: consumerPackageDetail(workshopPackage), history: history(workshopPackage) };
    },

    getConsumerExactReleasePage(rawPackageId, rawVersion) {
      const workshopPackage = requirePackage(rawPackageId);
      const release = findVisibleRelease(workshopPackage, rawVersion, 'listed');
      if (release === null) throw new RegistryReleaseNotFound();
      return {
        package: consumerPackageSummary(workshopPackage),
        release: consumerExactRelease(workshopPackage, release),
        history: history(workshopPackage),
      };
    },

    listTargets: (query) => runPromise(listTargets(query)),
  });
  queriesByIndex.set(index, { origin: authenticatedContentBaseUrl, query, lookups });
  return query;
}
