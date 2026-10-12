import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import semver from 'semver';
import { z } from 'zod';
import { compareSearchRank } from '@daoyuan/search/ranking';
import { createSubstringSearchProvider } from '@daoyuan/search/substring';

import {
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';
import {
  cardComponentIdSchemaV1,
  packageIdSchemaV1,
  packageTypeSchemaV1,
} from '@/modules/resolution/domain';
import {
  compareBinaryText,
  findSelectedDependencyPathToCore,
  type SelectedResolutionNode,
} from '@/modules/resolution/domain';

import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';
import {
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
import { WorkshopRegistryError } from './errors';
import {
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
} from './routes';
import {
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  registryContentBaseUrlSchema,
  registryArtifactIdentitySchemaV1,
  registryPackageAvailabilitySchemaV1,
  registryRelationMapSchemaV1,
  registryReleaseAvailabilitySchemaV1,
  registryReleaseDocumentLocatorSchemaV1,
} from './snapshot-common';
import type {
  RegistryAvailablePackageReleaseV2,
  RegistryAvailablePackageV3,
  RegistryIndex,
} from './snapshot-index';

const materializedReleaseContentCountsSchemaV1 = z.strictObject({
  worldbook: z.number().int().nonnegative().safe(),
  character: z.number().int().nonnegative().safe(),
  regex: z.number().int().nonnegative().safe(),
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
 * Index-only exact release projection. It does not invent `.dymod` signing-key
 * or README-presence facts that are not in the Registry Index. A yanked release
 * structurally cannot expose an install pathname or download URL.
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
  tags: RegistryAvailablePackageReleaseV2['tags'];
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

export const ConsumerDirectoryPageSchemaVersion = 1 as const;
export const ConsumerPublisherPageSchemaVersion = 1 as const;
export const ConsumerPackagePageSchemaVersion = 1 as const;
export const ConsumerExactReleasePageSchemaVersion = 1 as const;
export const CONSUMER_DIRECTORY_MAX_PAGE_SIZE = 30;
export const CONSUMER_DIRECTORY_RECENT_VERSION_LIMIT = 3;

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

export const consumerDirectoryItemSchemaV1 = z.intersection(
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

export const consumerDirectoryPageSchemaV1 = z.object({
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

export const consumerPublisherPageSchemaV1 = z.object({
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

const consumerReleaseContentCountsSchemaV1 = z.object({
  worldbook: z.number().int().nonnegative().safe(),
  character: z.number().int().nonnegative().safe(),
  regex: z.number().int().nonnegative().safe(),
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
    type: 'dlc' | 'mod';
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

export const consumerExactReleaseSchemaV1 = z.union([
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

export const consumerPackagePageSchemaV1 = z.object({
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

export const consumerExactReleasePageSchemaV1 = z.object({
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
  RegistryAvailablePackageReleaseV2,
  Readonly<{ availability: 'available' }>
>;

type DirectoryCandidate = Readonly<{
  package: RegistryAvailablePackageV3;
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
  publisher: RegistryAvailablePackageV3['publisher'],
): PublicPublisherSummaryV1 | null {
  return publisher === null
    ? null
    : publicPublisherSummarySchemaV1.parse(publisher);
}

function releaseSummary(
  release: RegistryAvailablePackageReleaseV2,
): z.infer<typeof materializedReleaseHistoryItemSchemaV1> {
  return materializedReleaseHistoryItemSchemaV1.parse({
    version: release.version,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    publishedAt: release.publishedAt,
    availability: release.availability,
  });
}

function exactRelease(
  workshopPackage: RegistryAvailablePackageV3,
  release: RegistryAvailablePackageReleaseV2,
): MaterializedExactReleaseV1 {
  const common = {
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    version: release.version,
    displayName: release.displayName,
    summary: release.summary,
    tags: release.tags,
    publishedAt: release.publishedAt,
    contentCounts: {
      worldbook: release.counts.worldbookEntries,
      character: release.counts.characterEntries,
      regex: release.counts.regexEntries,
      openingPresets: release.counts.openingPresets,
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

function consumerExactRelease(
  workshopPackage: RegistryAvailablePackageV3,
  release: RegistryAvailablePackageReleaseV2,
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
  workshopPackage: RegistryAvailablePackageV3,
): AvailableIndexRelease | null {
  return workshopPackage.releases.find((release): release is AvailableIndexRelease => (
    release.availability === registryReleaseAvailabilitySchemaV1.enum.available
  )) ?? null;
}

function resolveAuthenticatedThumbnailUrl(
  contentBaseUrl: string,
  pathname: string,
): string {
  const baseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const resolved = new URL(pathname, baseUrl).toString();
  if (resolved !== `${baseUrl}${pathname}`) {
    throw new TypeError('Registry thumbnail escaped its authenticated content origin');
  }
  return resolved;
}

function projectListItem(
  workshopPackage: RegistryAvailablePackageV3,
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
    latestRelease: releaseSummary(release),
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
  return consumerDirectoryItemSchemaV1.parse({
    ...projectListItem(candidate.package, candidate.latestRelease, contentBaseUrl),
    recentAvailableVersions,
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
  workshopPackage: RegistryAvailablePackageV3;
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
): readonly Readonly<{
  declaredById: string;
  targetId: string;
  range: string;
}>[] | null {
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
  return null;
}

/**
 * Creates a read-only projection over one already verified Registry generation.
 * The closure owns no persistence dependency and can therefore neither query
 * Neon nor fall back to an older request-time read model.
 */
export function createPublicIndexQuery(
  index: RegistryIndex,
  contentBaseUrl: string,
): PublicIndexQuery {
  const authenticatedContentBaseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const packages = new Map<string, RegistryAvailablePackageV3>();
  const publishers = new Map<string, NonNullable<RegistryAvailablePackageV3['publisher']>>();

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
      return latestRelease === null ? [] : [{ package: workshopPackage, latestRelease }];
    }).sort(compareDirectoryCandidates);
    return directoryCandidates;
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

  const requirePackage = (rawPackageId: string): RegistryAvailablePackageV3 => {
    const packageId = parsePackageId(rawPackageId);
    const workshopPackage = packages.get(packageId);
    if (!workshopPackage) throw registryNotFound('PACKAGE_NOT_FOUND');
    return workshopPackage;
  };

  const requirePublisher = (rawPublisherId: string): PublicPublisherDetailV1 => {
    const publisherId = parsePublisherId(rawPublisherId);
    const publisher = publishers.get(publisherId);
    if (!publisher) throw registryNotFound('PUBLISHER_NOT_FOUND');
    return publicPublisherDetailSchemaV1.parse(publisher);
  };

  const history = (workshopPackage: RegistryAvailablePackageV3) => (
    materializedReleaseHistorySchemaV1.parse({
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      releases: workshopPackage.releases.map(releaseSummary),
    })
  );

  const latest = (workshopPackage: RegistryAvailablePackageV3) => {
    const release = latestAvailableRelease(workshopPackage);
    return release === null ? null : exactRelease(workshopPackage, release);
  };

  const packageSummary = (
    workshopPackage: RegistryAvailablePackageV3,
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
    workshopPackage: RegistryAvailablePackageV3,
  ): MaterializedPackageDetailV1 => materializedPackageDetailSchemaV1.parse({
    packageId: workshopPackage.packageId,
    type: workshopPackage.type,
    publisher: publicPublisher(workshopPackage.publisher),
    latestRelease: latest(workshopPackage),
  });

  const consumerPackageSummary = (
    workshopPackage: RegistryAvailablePackageV3,
  ) => {
    const release = latestAvailableRelease(workshopPackage);
    return consumerPackageSummarySchemaV1.parse({
      packageId: workshopPackage.packageId,
      type: workshopPackage.type,
      publisher: publicPublisher(workshopPackage.publisher),
      latestRelease: release === null ? null : releaseSummary(release),
    });
  };

  const consumerPackageDetail = (
    workshopPackage: RegistryAvailablePackageV3,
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
    workshopPackage: RegistryAvailablePackageV3,
    rawVersion: string,
  ): RegistryAvailablePackageReleaseV2 => {
    const version = parseVersion(rawVersion);
    const release = workshopPackage.releases.find((candidate) => (
      candidate.version === version
    ));
    if (!release) throw registryNotFound('RELEASE_NOT_FOUND');
    return release;
  };

  const exact = (
    workshopPackage: RegistryAvailablePackageV3,
    rawVersion: string,
  ): MaterializedExactReleaseV1 => exactRelease(
    workshopPackage,
    requireExactRelease(workshopPackage, rawVersion),
  );

  type DirectoryListInput = Readonly<{
    query: string | null;
    type: 'all' | 'dlc' | 'mod';
    tag: RegistryAvailablePackageReleaseV2['tags'][number] | null;
    cursor: string | null;
    limit: number;
    publisherId: string | null;
  }>;

  const selectDirectoryPage = async (input: DirectoryListInput) => {
    const cursorScope = {
      query: input.query,
      type: input.type,
      tag: input.tag,
      publisherId: input.publisherId,
    };
    const after = input.cursor === null
      ? null
      : await decodePackageListCursor(input.cursor, cursorScope);
    const searchKeys = input.query === null
      ? null
      : await directorySearchProvider.search(
        input.query,
        new AbortController().signal,
      ).then((outcome) => {
        if (outcome.status !== 'success') {
          throw new WorkshopRegistryError(
            'REGISTRY_UNAVAILABLE',
            'public Registry search is unavailable',
          );
        }
        return new Set(
          [...outcome.hits]
            .sort(compareSearchRank)
            .map((hit) => hit.key),
        );
      });
    const selected = getDirectoryCandidates().filter((candidate) => (
      (input.type === 'all' || candidate.package.type === input.type)
      && (input.tag === null || candidate.latestRelease.tags.includes(input.tag))
      && (
        input.publisherId === null
        || candidate.package.publisher?.publisherId === input.publisherId
      )
      && (
        searchKeys === null
        || searchKeys.has(candidate.package.packageId)
      )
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
    return Object.freeze({ page, nextCursor });
  };

  const list = async (
    input: DirectoryListInput,
  ): Promise<PackageListResponseDataV1> => {
    const { page, nextCursor } = await selectDirectoryPage(input);
    return packageListResponseDataSchemaV1.parse({
      items: page.map((candidate) => projectListItem(
        candidate.package, candidate.latestRelease, authenticatedContentBaseUrl,
      )),
      nextCursor,
    });
  };

  const consumerList = async (
    input: DirectoryListInput,
  ): Promise<ConsumerDirectoryPageV1> => {
    const { page, nextCursor } = await selectDirectoryPage({
      ...input,
      limit: Math.min(input.limit, CONSUMER_DIRECTORY_MAX_PAGE_SIZE),
    });
    return consumerDirectoryPageSchemaV1.parse({
      items: page.map((candidate) => projectConsumerDirectoryItem(candidate, authenticatedContentBaseUrl)),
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
        tag: null,
        publisherId: publisher.publisherId,
      });
    },

    async getPublisherPage(rawPublisherId, query) {
      const publisher = requirePublisher(rawPublisherId);
      const input = publisherPackageListQueryCodec.decode(query).data;
      const result = await list({
        ...input,
        type: 'mod',
        tag: null,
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

    async getConsumerDirectoryPage(query) {
      const input = packageListQueryCodec.decode(query).data;
      return consumerList({ ...input, publisherId: null });
    },

    async getConsumerPublisherPage(rawPublisherId, query) {
      const publisher = requirePublisher(rawPublisherId);
      const input = publisherPackageListQueryCodec.decode(query).data;
      const packages = await consumerList({
        ...input,
        type: 'mod',
        tag: null,
        publisherId: publisher.publisherId,
      });
      return consumerPublisherPageSchemaV1.parse({ publisher, packages });
    },

    getConsumerPackagePage(rawPackageId) {
      const workshopPackage = requirePackage(rawPackageId);
      return consumerPackagePageSchemaV1.parse({
        detail: consumerPackageDetail(workshopPackage),
        history: history(workshopPackage),
      });
    },

    getConsumerExactReleasePage(rawPackageId, rawVersion) {
      const workshopPackage = requirePackage(rawPackageId);
      return consumerExactReleasePageSchemaV1.parse({
        package: consumerPackageSummary(workshopPackage),
        release: consumerExactRelease(
          workshopPackage,
          requireExactRelease(workshopPackage, rawVersion),
        ),
        history: history(workshopPackage),
      });
    },

    async listTargets(query) {
      const input = registryTargetsQueryCodec.decode(query).data;
      const packageTargetCandidates = getDirectoryCandidates().map((candidate) => {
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
      const targetCandidates: MaterializedTargetCandidate[] = [
        ...componentTargetCandidates(index.cardManifests),
        ...packageTargetCandidates,
      ];
      targetCandidates.sort((left, right) => compareBinaryText(left.targetId, right.targetId));
      const cursorScope = { query: input.query };
      const after = input.cursor === null
        ? null
        : await decodeRegistryTargetsCursor(input.cursor, cursorScope);
      const selected = targetCandidates.flatMap((candidate) => {
        if (
          (after !== null && compareBinaryText(candidate.targetId, after.targetId) <= 0)
          || !targetCandidateMatchesQuery(candidate, input.query)
        ) return [];
        const path = knownCoreDependencyPath(
          candidate.targetId,
          index.cardManifests,
          packageTargetCandidates,
        );
        return path === null ? [] : [{ candidate, path }];
      });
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
        ? await encodeRegistryTargetsCursor(
            { targetId: last.targetId },
            cursorScope,
          )
        : null;
      return registryTargetsResponseDataSchemaV1.parse({ targets, nextCursor });
    },
  });
}
