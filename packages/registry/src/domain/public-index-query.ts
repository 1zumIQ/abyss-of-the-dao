import { registryArtifactDownloadApiPath, registryArtifactDownloadPathSchemaV1 } from '@daoyuan/domain/registry/artifact-download';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import * as Effect from 'effect/Effect';
import semver from 'semver';
import { z } from 'zod';
import {
  isWorkshopPackageIdOfPublisher,
  workshopPackageTypeOf,
  type WorkshopPackageType,
} from '@daoyuan/content/workshop-identity';
import { compareSearchRank } from '@daoyuan/search/ranking';
import { createSubstringSearchProvider } from '@daoyuan/search/substring';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindShapeAt,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { registryEntryCountKey } from '@daoyuan/domain/registry/release-document';

import {
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@daoyuan/domain/mod-content/manifest';
import {
  cardComponentIdSchema,
  DAOYUAN_CORE_COMPONENT_ID,
} from '@daoyuan/domain/card-manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';

import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';
import {
  compareIsoInstants,
  compareIsoInstantKeys,
  isoInstantSortKey,
  MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicPackageListItemSchemaV1,
  publicPublisherDetailSchemaV1,
  publicPublisherSummarySchemaV1,
  publicReleaseSummarySchemaV1,
  publisherPackageListQueryCodec,
  registryTargetsQueryCodec,
  registryTargetsResponseDataSchemaV1,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicPackageListItemV1,
  type PublicPublisherDetailV1,
  type PublicPublisherSummaryV1,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseDataV1,
} from './contracts';
import {
  decodePackageListCursor,
  decodeRegistryTargetsCursor,
  encodePackageListCursor,
  encodeRegistryTargetsCursor,
} from './cursor';
import { runPromise } from '@daoyuan/effect-kit/run';

import { WorkshopRegistryError } from './errors';

import {
  registryArtifactIdentitySchemaV1,
  registryPackageAvailabilitySchemaV1,
  registryRelationMapSchemaV1,
  registryReleaseAvailabilitySchemaV1,
  registryReleaseDocumentLocatorSchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import { REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE } from '@daoyuan/domain/registry/snapshot-limits';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import type {
  RegistryAvailablePackageReleaseV6,
  RegistryAvailablePackageV6,
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';

const materializedCountSchema = z.number().int().nonnegative().safe();

/** In-process query result; never serialized, so it states every current count. */
const materializedReleaseContentCountsSchemaV1 = z.strictObject({
  ...workshopEntryKindShapeAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, materializedCountSchema),
  openingPresets: z.number().int().nonnegative().safe().optional().default(0),
  styles: z.number().int().nonnegative().safe(),
  assets: z.number().int().nonnegative().safe(),
});

const materializedReleaseRelationCountsSchemaV1 = z.strictObject({
  dependencies: z.number().int().nonnegative().safe(),
  conflicts: z.number().int().nonnegative().safe(),
});

const materializedAvailableArtifactSchemaV1 = z.strictObject({
  ...registryArtifactIdentitySchemaV1.shape,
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
    type: WorkshopPackageType;
    publisher: PublicPublisherSummaryV1 | null;
  }>,
  context: z.RefinementCtx,
): void {
  if (workshopPackageTypeOf(value.packageId) !== value.type) {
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
      || !isWorkshopPackageIdOfPublisher(value.packageId, value.publisher.publisherId)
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
    type: WorkshopPackageType;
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
 * Index-only exact release projection. It does not invent `.dymod` signing-key
 * or README-presence facts that are not in the Registry Index. A yanked release
 * structurally cannot expose an install pathname or download URL.
 */
const materializedExactReleaseSchemaV1 = z.union([
  materializedAvailableExactReleaseSchemaV1,
  materializedYankedExactReleaseSchemaV1,
]);

const materializedReleaseHistoryItemSchemaV1 = z.strictObject({
  ...publicReleaseSummarySchemaV1.shape,
  availability: registryReleaseAvailabilitySchemaV1,
});

const materializedReleaseHistorySchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  releases: z.array(materializedReleaseHistoryItemSchemaV1)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine((history, context) => {
  if (workshopPackageTypeOf(history.packageId) !== history.type) {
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

const materializedPackageDetailSchemaV1 = z.strictObject({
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
  tags: RegistryAvailablePackageReleaseV6['tags'];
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
    && left.tags.length === right.tags.length
    && left.tags.every((tag, index) => right.tags[index] === tag)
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

const ConsumerDirectoryPageSchemaVersion = 1 as const;
const ConsumerPublisherPageSchemaVersion = 1 as const;
const ConsumerPackagePageSchemaVersion = 1 as const;
const ConsumerExactReleasePageSchemaVersion = 1 as const;
const CONSUMER_DIRECTORY_MAX_PAGE_SIZE = 30;
const CONSUMER_DIRECTORY_RECENT_VERSION_LIMIT = 3;

const consumerRecentAvailableVersionsSchemaV1 = z.array(packageVersionSchema)
  .min(1)
  .max(CONSUMER_DIRECTORY_RECENT_VERSION_LIMIT)
  .superRefine((versions, context) => {
    versions.forEach((version, index) => {
      if (index === 0 || semver.gt(versions[index - 1], version)) return;
      context.addIssue({
        code: 'custom',
        path: [index],
        message: 'Recent available versions must use descending SemVer order',
      });
    });
  });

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
    .superRefine((items, context) => {
      const packageIds = new Set<string>();
      items.forEach((item, index) => {
        if (packageIds.has(item.packageId)) {
          context.addIssue({
            code: 'custom',
            path: [index, 'packageId'],
            message: 'Consumer directory package IDs must be unique',
          });
        }
        packageIds.add(item.packageId);
        if (index === 0) return;
        const previous = items[index - 1];
        const byPublishedAt = compareIsoInstants(
          previous.latestRelease.publishedAt,
          item.latestRelease.publishedAt,
        );
        if (
          byPublishedAt > 0
          || (
            byPublishedAt === 0
            && compareBinaryText(previous.packageId, item.packageId) < 0
          )
        ) return;
        context.addIssue({
          code: 'custom',
          path: [index, 'packageId'],
          message: 'Consumer directory items must use stable public ordering',
        });
      });
    }),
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

const consumerReleaseHistoryItemSchemaV1 = z.object({
  ...publicReleaseSummarySchemaV1.shape,
  availability: registryReleaseAvailabilitySchemaV1,
});

const consumerReleaseHistorySchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  releases: z.array(consumerReleaseHistoryItemSchemaV1)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine((history, context) => {
  if (workshopPackageTypeOf(history.packageId) !== history.type) {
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
        message: 'Consumer release history versions must be unique',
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
        message: 'Consumer release history must use descending SemVer order',
      });
    }
  });
});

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

export const consumerPackagePageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerPackagePageSchemaVersion,
  consumerPackagePageSchemaV1,
);
export const consumerExactReleasePageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerExactReleasePageSchemaVersion,
  consumerExactReleasePageSchemaV1,
);
export const consumerDirectoryPageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerDirectoryPageSchemaVersion,
  consumerDirectoryPageSchemaV1,
);
export const consumerPublisherPageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerPublisherPageSchemaVersion,
  consumerPublisherPageSchemaV1,
);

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

type MaterializedExactReleaseV1 = z.infer<
  typeof materializedExactReleaseSchemaV1
>;
type MaterializedReleaseHistoryV1 = z.infer<
  typeof materializedReleaseHistorySchemaV1
>;
type MaterializedPackageDetailV1 = z.infer<
  typeof materializedPackageDetailSchemaV1
>;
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

export type PublicIndexQuery = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getPublisher: (publisherId: string) => PublicPublisherDetailV1;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  getPackage: (packageId: string) => MaterializedPackageDetailV1;
  getLatestRelease: (packageId: string) => MaterializedExactReleaseV1 | null;
  getReleaseHistory: (packageId: string) => MaterializedReleaseHistoryV1;
  getExactRelease: (packageId: string, version: string) => MaterializedExactReleaseV1;
  getConsumerDirectoryPage: (
    query: PackageListQueryV1,
  ) => Promise<ConsumerDirectoryPageV1>;
  getConsumerPublisherPage: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<ConsumerPublisherPageV1>;
  getConsumerPackagePage: (packageId: string) => ConsumerPackagePageV1;
  getConsumerExactReleasePage: (
    packageId: string,
    version: string,
  ) => ConsumerExactReleasePageV1;
  listTargets: (
    query: RegistryTargetsQueryV1,
  ) => Promise<RegistryTargetsResponseDataV1>;
}>;

type AvailableIndexRelease = Extract<
  RegistryAvailablePackageReleaseV6,
  Readonly<{ availability: 'available' }>
>;

type DirectoryCandidate = Readonly<{
  publishedAtKey: ReturnType<typeof isoInstantSortKey>;
  package: RegistryAvailablePackageV6;
  latestRelease: AvailableIndexRelease;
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

const contentCountKeys = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
  .map(kind => [kind, registryEntryCountKey(kind)] as const);

const releaseContentCounts = new WeakMap<RegistryAvailablePackageReleaseV6, MaterializedExactReleaseV1['contentCounts']>();
function contentCounts(release: RegistryAvailablePackageReleaseV6) {
  let counts = releaseContentCounts.get(release);
  if (!counts) {
    counts = {
      ...Object.fromEntries(contentCountKeys.map(([kind, key]) => [kind, release.counts[key]])) as Record<typeof contentCountKeys[number][0], number>,
      openingPresets: release.counts.openingPresets, styles: release.counts.styles, assets: release.counts.assets,
    };
    releaseContentCounts.set(release, counts);
  }
  return { ...counts };
}

const artifactPaths = new WeakMap<RegistryAvailablePackageV6, Map<string, string>>();
function artifactDownloadPath(pkg: RegistryAvailablePackageV6, version: string): string {
  let paths = artifactPaths.get(pkg);
  if (!paths) {
    paths = new Map();
    artifactPaths.set(pkg, paths);
  }
  let path = paths.get(version);
  if (path === undefined) {
    path = registryArtifactDownloadApiPath(pkg.packageId, version);
    paths.set(version, path);
  }
  return path;
}

function exactRelease(
  workshopPackage: RegistryAvailablePackageV6,
  release: RegistryAvailablePackageReleaseV6,
): MaterializedExactReleaseV1 {
  const common = {
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    version: release.version,
    displayName: release.displayName,
    summary: release.summary,
    tags: [...release.tags],
    publishedAt: release.publishedAt,
    contentCounts: contentCounts(release),
    relationCounts: {
      dependencies: release.counts.dependencies,
      conflicts: release.counts.conflicts,
    },
    dependencies: { ...release.dependencies },
    conflicts: { ...release.conflicts },
    releaseDocument: { ...release.releaseDocument },
  };

  if (release.availability === 'available') {
    const downloadUrl = artifactDownloadPath(workshopPackage, release.version);
    const result = { ...common, availability: release.availability, artifact: { ...release.artifact, downloadUrl } };
    // The public download URL has a separate maximum length. Preserve its exact
    // schema diagnostics if a valid Registry ID produces an oversized path.
    return downloadUrl.length > registryArtifactDownloadPathSchemaV1.maxLength! ? materializedExactReleaseSchemaV1.parse(result) : result;
  }
  return { ...common, availability: release.availability, artifact: { ...release.artifact } };
}

function consumerExactRelease(
  workshopPackage: RegistryAvailablePackageV6,
  release: RegistryAvailablePackageReleaseV6,
): ConsumerExactReleaseV1 {
  const materialized = exactRelease(workshopPackage, release);
  return consumerExactReleaseSchemaV1.parse({
    packageId: materialized.packageId,
    type: materialized.type,
    publisher: materialized.publisher,
    version: materialized.version,
    displayName: materialized.displayName,
    summary: materialized.summary,
    tags: materialized.tags,
    publishedAt: materialized.publishedAt,
    availability: materialized.availability,
    contentCounts: materialized.contentCounts,
    relationCounts: materialized.relationCounts,
    relations: projectBoundedReleaseRelations(
      materialized.dependencies,
      materialized.conflicts,
    ),
    artifact: {
      sha256: materialized.artifact.sha256,
      byteLength: materialized.artifact.byteLength,
      mediaType: materialized.artifact.mediaType,
    },
  });
}

function latestAvailableRelease(
  workshopPackage: RegistryAvailablePackageV6,
): AvailableIndexRelease | null {
  return workshopPackage.releases.find((release): release is AvailableIndexRelease => (
    release.availability === registryReleaseAvailabilitySchemaV1.enum.available
  )) ?? null;
}

function resolveAuthenticatedThumbnailUrl(
  contentBaseUrl: string,
  pathname: string,
): string {
  const baseUrl = contentBaseUrl;
  const resolved = new URL(pathname, baseUrl).toString();
  if (resolved !== `${baseUrl}${pathname}`) {
    throw new TypeError('Registry thumbnail escaped its authenticated content origin');
  }
  return resolved;
}

function projectListItem(
  workshopPackage: RegistryAvailablePackageV6,
  release: DirectoryCandidate['latestRelease'],
  contentBaseUrl: string,
): PublicPackageListItemV1 {
  const thumbnail = release.thumbnail === null
    ? null
    : {
        url: resolveAuthenticatedThumbnailUrl(contentBaseUrl, release.thumbnail.pathname),
        width: release.thumbnail.width,
        height: release.thumbnail.height,
        blurDataURL: release.thumbnail.blurDataURL,
      };
  return publicPackageListItemSchemaV1.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    latestRelease: {
      version: release.version, displayName: release.displayName, summary: release.summary,
      tags: [...release.tags], publishedAt: release.publishedAt,
    },
    publisher: publicPublisher(workshopPackage.publisher),
    thumbnail,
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

function compareDirectoryCandidates(left: DirectoryCandidate, right: DirectoryCandidate): number {
  const byPublishedAt = compareIsoInstantKeys(right.publishedAtKey, left.publishedAtKey);
  return byPublishedAt !== 0
    ? byPublishedAt
    : compareBinaryText(left.package.packageId, right.package.packageId);
}

/** Shared metadata matching for the signed index and browser entry-search results. */
export function publicPackageMatchesQuery(
  item: Pick<PublicPackageListItemV1, 'packageId' | 'latestRelease' | 'publisher'>,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  return [item.packageId, item.latestRelease.displayName, item.latestRelease.summary, item.publisher?.currentDisplayName]
    .some((value) => value?.toLowerCase().includes(needle) === true);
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

type MaterializedCardManifest = RegistryIndex['cardManifests'][number];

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
  workshopPackage: RegistryAvailablePackageV6;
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
    const targetId = cardComponentIdSchema.parse(rawTargetId);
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

type KnownCoreDependencyStep = Readonly<{
  declaredById: string;
  targetId: string;
  range: string;
}>;
type KnownCoreDependencyPath = readonly KnownCoreDependencyStep[];

/** Index only the next hop of each shortest path, sharing suffixes. */
function manifestCorePaths(
  manifest: MaterializedCardManifest,
  packages: readonly MaterializedPackageTargetCandidate[],
) {
  const core = DAOYUAN_CORE_COMPONENT_ID;
  const nextHop = new Map<string, KnownCoreDependencyStep | null>();
  if (!manifest.components.some(({ id }) => id === core)) return nextHop;

  const dependents = new Map<string, KnownCoreDependencyStep[]>();
  function addDependencies(id: string, dependencies: Readonly<Record<string, string>>) {
    for (const [targetId, range] of Object.entries(dependencies)) {
      const step = { declaredById: id, targetId, range };
      const existing = dependents.get(targetId);
      if (existing) existing.push(step);
      else dependents.set(targetId, [step]);
    }
  }
  for (const component of manifest.components) addDependencies(component.id, component.dependencies);
  for (const pkg of packages) addDependencies(pkg.targetId, pkg.latestRelease.dependencies);

  // Unknown targets cannot enter the queue. A layer only considers nodes
  // absent from earlier layers, so every candidate edge is a shortest hop.
  nextHop.set(core, null);
  let layer: string[] = [core];
  while (layer.length > 0) {
    const next = new Map<string, KnownCoreDependencyStep>();
    for (const id of layer) {
      for (const step of dependents.get(id) ?? []) {
        if (nextHop.has(step.declaredById)) continue;
        const best = next.get(step.declaredById);
        // From the same dependent, declarations to distinct registry IDs
        // first differ at targetId. That first hop therefore decides the
        // full declaration-list tie, regardless of the rest of either path.
        if (!best || compareBinaryText(step.targetId, best.targetId) < 0) {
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
  const packages = new Map<string, RegistryAvailablePackageV6>();
  const publishers = new Map<string, NonNullable<RegistryAvailablePackageV6['publisher']>>();

  for (const workshopPackage of index.packages) {
    if (
      workshopPackage.availability
      !== registryPackageAvailabilitySchemaV1.enum.available
    ) continue;

    packages.set(workshopPackage.packageId, workshopPackage);
    if (workshopPackage.publisher !== null) {
      publishers.set(
        workshopPackage.publisher.publisherId,
        workshopPackage.publisher,
      );
    }
  }
  // Exact reads need only the identity maps. Directory sorting and display
  // projections belong to directory reads, and resolver candidates to targets.
  let directoryCandidates: DirectoryCandidate[] | undefined;
  const getDirectoryCandidates = (): DirectoryCandidate[] => {
    directoryCandidates ??= [...packages.values()].flatMap((workshopPackage) => {
      const latestRelease = latestAvailableRelease(workshopPackage);
      return latestRelease === null ? [] : [{ package: workshopPackage, latestRelease, publishedAtKey: isoInstantSortKey(latestRelease.publishedAt) }];
    }).sort(compareDirectoryCandidates);
    return directoryCandidates;
  };
  // Resolver targets and each target's known-core dependency path are pure
  // functions of this generation: derive them once, not on every read.
  let targetState: Readonly<{
    candidates: readonly MaterializedTargetCandidate[];
    manifestPaths: readonly (() => ReturnType<typeof manifestCorePaths>)[];
    paths: Map<string, KnownCoreDependencyPath | null>;
  }> | undefined;
  const getTargetState = () => {
    if (targetState === undefined) {
      const packageCandidates = getDirectoryCandidates().map((candidate) => {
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
          availableVersions: availableVersions.slice(0, MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS),
          availableVersionsTruncated: availableVersions.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
        });
      });
      const candidates: MaterializedTargetCandidate[] = [
        ...componentTargetCandidates(index.cardManifests),
        ...packageCandidates,
      ];
      candidates.sort((left, right) => compareBinaryText(left.targetId, right.targetId));
      const manifests = [...index.cardManifests].sort((left, right) => (
        semver.rcompare(left.coreVersion, right.coreVersion)
      ));
      targetState = Object.freeze({
        candidates,
        manifestPaths: manifests.map((manifest) => {
          let hops: ReturnType<typeof manifestCorePaths> | undefined;
          return () => hops ??= manifestCorePaths(manifest, packageCandidates);
        }),
        paths: new Map(),
      });
    }
    return targetState;
  };
  const getKnownCoreDependencyPath = (targetId: string) => {
    const { manifestPaths, paths } = getTargetState();
    const cached = paths.get(targetId);
    if (cached !== undefined) return cached;
    for (const getHops of manifestPaths) {
      const hops = getHops();
      let step = hops.get(targetId);
      if (step === undefined) continue;
      const path: KnownCoreDependencyStep[] = [];
      while (step) {
        path.push(step);
        step = hops.get(step.targetId);
      }
      paths.set(targetId, path);
      return path;
    }
    paths.set(targetId, null);
    return null;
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

  return { packages, publishers, getDirectoryCandidates, getTargetState, getKnownCoreDependencyPath, directorySearchProvider };
}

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
  const { packages, publishers, getDirectoryCandidates, getTargetState, getKnownCoreDependencyPath, directorySearchProvider } = lookups;
  const requirePackage = (rawPackageId: string): RegistryAvailablePackageV6 => {
    const packageId = parsePackageId(rawPackageId);
    const workshopPackage = packages.get(packageId);
    if (!workshopPackage) throw registryNotFound('PACKAGE_NOT_FOUND');
    return workshopPackage;
  };

  const requirePublisher = (rawPublisherId: string): PublicPublisherDetailV1 => {
    const publisherId = parsePublisherId(rawPublisherId);
    const publisher = publishers.get(publisherId);
    if (!publisher) throw registryNotFound('PUBLISHER_NOT_FOUND');
    return { publisherId, currentDisplayName: publisher.currentDisplayName, currentAvatarUrl: publisher.currentAvatarUrl };
  };

  const history = (workshopPackage: RegistryAvailablePackageV6) => (
    materializedReleaseHistorySchemaV1.parse({
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      releases: workshopPackage.releases.map(releaseSummary),
    })
  );

  const latest = (workshopPackage: RegistryAvailablePackageV6) => {
    const release = latestAvailableRelease(workshopPackage);
    return release === null ? null : exactRelease(workshopPackage, release);
  };

  const packageDetail = (
    workshopPackage: RegistryAvailablePackageV6,
  ): MaterializedPackageDetailV1 => materializedPackageDetailSchemaV1.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    latestRelease: latest(workshopPackage),
  });

  const consumerPackageSummary = (
    workshopPackage: RegistryAvailablePackageV6,
  ) => {
    const release = latestAvailableRelease(workshopPackage);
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
    const release = latestAvailableRelease(workshopPackage);
    return consumerPackageDetailSchemaV1.parse({
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      publisher: publicPublisher(workshopPackage.publisher),
      latestRelease: release === null
        ? null
        : consumerExactRelease(workshopPackage, release),
    });
  };

  const requireExactRelease = (
    workshopPackage: RegistryAvailablePackageV6,
    rawVersion: string,
  ): RegistryAvailablePackageReleaseV6 => {
    const version = parseVersion(rawVersion);
    const release = workshopPackage.releases.find((candidate) => (
      candidate.version === version
    ));
    if (!release) throw registryNotFound('RELEASE_NOT_FOUND');
    return release;
  };

  // An exact page and its content sections read the same validated coordinate.
  // Only source records are shared; every projection remains detached.
  let lastCoordinate: { pkg: RegistryAvailablePackageV6; release: RegistryAvailablePackageReleaseV6 } | undefined;
  const requireCoordinate = (rawPackageId: string, rawVersion: string) => {
    if (lastCoordinate && lastCoordinate.pkg.packageId === rawPackageId && lastCoordinate.release.version === rawVersion) return lastCoordinate;
    const pkg = requirePackage(rawPackageId);
    const release = requireExactRelease(pkg, rawVersion);
    lastCoordinate = { pkg, release };
    return lastCoordinate;
  };

  type DirectoryListInput = Readonly<{
    query: string | null;
    type: 'all' | WorkshopPackageType;
    tag: RegistryAvailablePackageReleaseV6['tags'][number] | null;
    cursor: string | null;
    limit: number;
    publisherId: string | null;
  }>;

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
    const searchKeys = input.query === null
      ? null
      : yield* searchDirectory(input.query);
    const selected: DirectoryCandidate[] = [];
    for (const candidate of getDirectoryCandidates()) {
      if (
        (input.type === 'all' || candidate.package.type === input.type)
        && (input.tag === null || candidate.latestRelease.tags.includes(input.tag))
        && (input.publisherId === null || candidate.package.publisher?.publisherId === input.publisherId)
        && (searchKeys === null || searchKeys.has(candidate.package.packageId))
        && candidateIsAfterCursor(candidate, after)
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
      item = projectConsumerDirectoryItem(candidate, authenticatedContentBaseUrl);
      directoryItems.set(candidate, item);
    }
    return {
      ...(item.type === 'dlc' ? item : { ...item, publisher: { ...item.publisher } }), thumbnail: item.thumbnail && { ...item.thumbnail },
      latestRelease: { ...item.latestRelease, tags: [...item.latestRelease.tags] },
      recentAvailableVersions: [...item.recentAvailableVersions],
    };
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
          tags: candidate.latestRelease.tags,
          publishedAt: candidate.latestRelease.publishedAt,
        },
        publisher: publicPublisher(candidate.workshopPackage.publisher),
        availableVersions: candidate.availableVersions,
        availableVersionsTruncated: candidate.availableVersionsTruncated,
        knownCoreDependencyPath: path,
      };
    });
    const last = page.at(-1)?.candidate;
    const nextCursor = selected.length > input.limit && last
      ? yield* encodeRegistryTargetsCursor(
          { targetId: last.targetId },
          cursorScope,
        )
      : null;
    return registryTargetsResponseDataSchemaV1.parse({ targets, nextCursor });
  });

  const query: PublicIndexQuery = Object.freeze({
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
      return packageDetail(requirePackage(rawPackageId));
    },

    getLatestRelease(rawPackageId) {
      return latest(requirePackage(rawPackageId));
    },

    getReleaseHistory(rawPackageId) {
      return history(requirePackage(rawPackageId));
    },

    getExactRelease(rawPackageId, rawVersion) {
      const { pkg, release } = requireCoordinate(rawPackageId, rawVersion);
      return exactRelease(pkg, release);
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

    getConsumerPackagePage(rawPackageId) {
      const workshopPackage = requirePackage(rawPackageId);
      return { detail: consumerPackageDetail(workshopPackage), history: history(workshopPackage) };
    },

    getConsumerExactReleasePage(rawPackageId, rawVersion) {
      const { pkg: workshopPackage, release } = requireCoordinate(rawPackageId, rawVersion);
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
