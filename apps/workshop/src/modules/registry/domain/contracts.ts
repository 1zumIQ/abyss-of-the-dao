import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import semver from 'semver';
import { z } from 'zod';

import { workshopImageBlurDataUrlSchema } from '@/modules/assets/domain';
import {
  assetIdSchema,
  blobIdSchema,
  displayLabelSchema,
  entryIdSchema,
  normalizedTextSchema,
  packageSummarySchema,
  packageTitleSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  assetPathSchemaV1,
  dlcPackageSchemaV1,
  dymodKeyIdSchema,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
  semverRangeSchema,
} from '@/modules/content/domain';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
  DYMOD_MAX_ARCHIVE_ENTRIES,
  DYMOD_MAX_README_BYTES,
} from '@/modules/dymod/domain';
import {
  cardComponentIdSchemaV1,
  dependencyDeclarationSchemaV1,
  packageIdSchemaV1,
  packageTypeSchemaV1,
  resolutionNodeIdSchemaV1,
} from '@/modules/resolution/domain';
import { compareBinaryText } from '@/modules/resolution/domain';

import {
  registryArtifactDownloadPathSchemaV1,
  registryReleaseReadmeRawPathSchemaV1,
} from './routes';
import { registryReleaseAvailabilitySchemaV1 } from './snapshot-common';

export const WorkshopRegistryProtocolSchemaVersion = 1 as const;
export const WorkshopRegistryPackageListResponseSchemaVersion = 2 as const;
/**
 * These four compatibility responses evolve independently from both the V1
 * directory protocol and one another. They currently advance together because
 * the materialized Registry migration adds the same availability boundary, but
 * future changes to one response must not force unrelated response versions.
 */
export const WorkshopRegistryReleaseHistoryResponseSchemaVersion = 2 as const;
export const WorkshopRegistryExactReleaseResponseSchemaVersion = 2 as const;
export const WorkshopRegistryPackageDetailResponseSchemaVersion = 2 as const;
export const WorkshopRegistryReleaseRelationsResponseSchemaVersion = 2 as const;
export const MAX_PACKAGE_LIST_PAGE_SIZE = 100;
export const DEFAULT_PACKAGE_LIST_PAGE_SIZE = 30;
export const MAX_REGISTRY_TARGETS_PAGE_SIZE = 50;
export const DEFAULT_REGISTRY_TARGETS_PAGE_SIZE = 20;
export const MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS = 32;
export const MAX_REGISTRY_TARGET_CORE_PATH_STEPS = 64;
export const MAX_REGISTRY_SEARCH_QUERY_CHARS = 256;
export const MAX_REGISTRY_CURSOR_CHARS = 1_024;
export const MAX_PUBLIC_RELEASE_ASSET_ITEMS = 100;
export const MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS = 50;
export const MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES = 64 * 1024;
export const MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES = 2_000;

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;
const REGISTRY_SEARCH_WHITESPACE_PATTERN = /\s+/gu;

const addDuplicateIssues = <Value>(
  values: readonly Value[],
  keyOf: (value: Value) => string,
  context: z.RefinementCtx,
  message: string,
) => {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    const key = keyOf(value);
    if (seen.has(key)) {
      context.addIssue({ code: 'custom', path: [index], message });
      return;
    }
    seen.add(key);
  });
};

const addDescendingVersionIssues = <Value>(
  values: readonly Value[],
  versionOf: (value: Value) => string,
  context: z.RefinementCtx,
) => {
  values.forEach((value, index) => {
    if (index === 0 || semver.gt(versionOf(values[index - 1]), versionOf(value))) return;
    context.addIssue({
      code: 'custom',
      path: [index],
      message: 'Release versions must be unique and use descending SemVer order',
    });
  });
};

function compareIsoInstants(left: string, right: string): number {
  const leftMilliseconds = Date.parse(left);
  const rightMilliseconds = Date.parse(right);
  if (leftMilliseconds !== rightMilliseconds) {
    return leftMilliseconds < rightMilliseconds ? -1 : 1;
  }

  // Date truncates ISO fractions to milliseconds. Preserve PostgreSQL's
  // microsecond precision so cursor ordering remains exact for releases that
  // land inside the same millisecond.
  const fraction = (value: string) => (
    value.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/u)?.[1].slice(3) ?? ''
  );
  const leftFraction = fraction(left);
  const rightFraction = fraction(right);
  const width = Math.max(leftFraction.length, rightFraction.length);
  const normalizedLeft = leftFraction.padEnd(width, '0');
  const normalizedRight = rightFraction.padEnd(width, '0');
  return normalizedLeft < normalizedRight
    ? -1
    : normalizedLeft > normalizedRight
      ? 1
      : 0;
}

const validatePackageType = (
  value: Readonly<{ packageId: string; type: z.infer<typeof packageTypeSchemaV1> }>,
  context: z.RefinementCtx,
) => {
  if (!value.packageId.startsWith(`${value.type}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its public package ID',
    });
  }
};

const validatePublisherProjection = (
  value: Readonly<{
    packageId: string;
    type: z.infer<typeof packageTypeSchemaV1>;
    publisher: PublicPublisherSummaryV1 | null;
  }>,
  context: z.RefinementCtx,
) => {
  if (value.type === 'dlc') {
    if (value.publisher !== null) {
      context.addIssue({
        code: 'custom',
        path: ['publisher'],
        message: 'Official DLC packages do not have a publisher projection',
      });
    }
    return;
  }

  if (
    value.publisher === null
    || !value.packageId.startsWith(`mod:${value.publisher.publisherId}.`)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'MOD publisher must match the publisher segment of its package ID',
    });
  }
};

export const registrySearchQuerySchemaV1 = z.union([
  z.string().max(MAX_REGISTRY_SEARCH_QUERY_CHARS),
  z.null(),
]).transform((value) => {
  if (value === null) return null;
  const normalized = value
    .normalize('NFC')
    .trim()
    .replace(REGISTRY_SEARCH_WHITESPACE_PATTERN, ' ');
  return normalized.length === 0 ? null : normalized;
}).pipe(normalizedTextSchema.max(MAX_REGISTRY_SEARCH_QUERY_CHARS).nullable());

export const registryTargetSearchQuerySchemaV1 = z.string()
  .max(MAX_REGISTRY_SEARCH_QUERY_CHARS)
  .transform((value) => value
    .normalize('NFC')
    .trim()
    .replace(REGISTRY_SEARCH_WHITESPACE_PATTERN, ' '))
  .pipe(normalizedTextSchema
    .min(2)
    .max(MAX_REGISTRY_SEARCH_QUERY_CHARS));

export const packageListTypeFilterSchemaV1 = z.enum(['all', 'dlc', 'mod']);

export const opaqueRegistryCursorSchemaV1 = z.string()
  .min(1)
  .max(MAX_REGISTRY_CURSOR_CHARS)
  .regex(BASE64URL_PATTERN);

export const packageListQueryScopeSchemaV1 = z.object({
  query: registrySearchQuerySchemaV1.default(null),
  type: packageListTypeFilterSchemaV1.default('all'),
});

export const packageListQueryDataSchemaV1 = z.object({
  ...packageListQueryScopeSchemaV1.shape,
  cursor: opaqueRegistryCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .default(DEFAULT_PACKAGE_LIST_PAGE_SIZE),
});

export const packageListQueryEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  packageListQueryDataSchemaV1,
);

export const packageListQueryCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: packageListQueryDataSchemaV1,
  persistedSchema: packageListQueryEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publisherPackageListQueryDataSchemaV1 = z.object({
  query: registrySearchQuerySchemaV1.default(null),
  cursor: opaqueRegistryCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .default(DEFAULT_PACKAGE_LIST_PAGE_SIZE),
});

export const publisherPackageListQueryEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publisherPackageListQueryDataSchemaV1,
);

export const publisherPackageListQueryCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publisherPackageListQueryDataSchemaV1,
  persistedSchema: publisherPackageListQueryEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const registryTargetsQueryDataSchemaV1 = z.object({
  query: registryTargetSearchQuerySchemaV1,
  cursor: opaqueRegistryCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_REGISTRY_TARGETS_PAGE_SIZE)
    .default(DEFAULT_REGISTRY_TARGETS_PAGE_SIZE),
});

export const registryTargetsQueryEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  registryTargetsQueryDataSchemaV1,
);

export const registryTargetsQueryCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: registryTargetsQueryDataSchemaV1,
  persistedSchema: registryTargetsQueryEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicPublisherSummarySchemaV1 = z.object({
  publisherId: publisherIdSchema,
  currentDisplayName: displayLabelSchema,
  currentAvatarUrl: z.url().startsWith('https://').nullable(),
});

export const publicReleaseSummarySchemaV1 = z.object({
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  publishedAt: z.iso.datetime({ offset: true }),
});

const publicDlcPackageListItemSchemaV1 = z.object({
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  latestRelease: publicReleaseSummarySchemaV1,
  publisher: z.null(),
});

const publicModPackageListItemSchemaV1 = z.object({
  packageId: modPackageSchemaV1.shape.id,
  type: z.literal('mod'),
  latestRelease: publicReleaseSummarySchemaV1,
  publisher: publicPublisherSummarySchemaV1,
}).superRefine(validatePublisherProjection);

export const publicPackageListItemSchemaV1 = z.discriminatedUnion('type', [
  publicDlcPackageListItemSchemaV1,
  publicModPackageListItemSchemaV1,
]);

export const publicThumbnailSchemaV1 = z.object({
  url: z.url().startsWith('https://').max(2_048),
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  blurDataURL: workshopImageBlurDataUrlSchema,
});

const publicDlcPackageListItemSchemaV2 = z.object({
  ...publicDlcPackageListItemSchemaV1.shape,
  thumbnail: publicThumbnailSchemaV1.nullable(),
});

const publicModPackageListItemSchemaV2 = z.object({
  ...publicModPackageListItemSchemaV1.shape,
  thumbnail: publicThumbnailSchemaV1.nullable(),
}).superRefine(validatePublisherProjection);

export const publicPackageListItemSchemaV2 = z.discriminatedUnion('type', [
  publicDlcPackageListItemSchemaV2,
  publicModPackageListItemSchemaV2,
]);

function addPackageListIssues(
  items: readonly Readonly<{
    packageId: string;
    latestRelease: Readonly<{ publishedAt: string }>;
  }>[],
  context: z.RefinementCtx,
): void {
  addDuplicateIssues(
    items,
    ({ packageId }) => packageId,
    context,
    'Package list items must have unique package IDs',
  );
  items.forEach((item, index) => {
    if (index === 0) return;
    const previous = items[index - 1];
    const byPublishedAt = compareIsoInstants(
      previous.latestRelease.publishedAt,
      item.latestRelease.publishedAt,
    );
    if (
      byPublishedAt > 0
      || (byPublishedAt === 0 && previous.packageId < item.packageId)
    ) return;
    context.addIssue({
      code: 'custom',
      path: [index],
      message: 'Package list must use latestPublishedAt DESC, packageId ASC order',
    });
  });
}

export const packageListResponseDataSchemaV1 = z.object({
  items: z.array(publicPackageListItemSchemaV1)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .superRefine(addPackageListIssues),
  nextCursor: opaqueRegistryCursorSchemaV1.nullable(),
});

export const packageListResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  packageListResponseDataSchemaV1,
);

export const packageListResponseDataSchemaV2 = z.object({
  items: z.array(publicPackageListItemSchemaV2)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .superRefine(addPackageListIssues),
  nextCursor: opaqueRegistryCursorSchemaV1.nullable(),
});

export const packageListResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopRegistryPackageListResponseSchemaVersion,
  packageListResponseDataSchemaV2,
);

export const packageListResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryPackageListResponseSchemaVersion,
  dataSchema: packageListResponseDataSchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    packageListResponseEnvelopeSchemaV1,
    packageListResponseEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        ...persisted.data,
        items: persisted.data.items.map((item) => ({
          ...item,
          thumbnail: null,
        })),
      }
    : persisted.data,
});

export const publicReleaseHistoryItemSchemaV1 = publicReleaseSummarySchemaV1;

export const publicReleaseHistorySchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  releases: z.array(publicReleaseHistoryItemSchemaV1)
    .min(1)
    .superRefine((releases, context) => {
      addDuplicateIssues(
        releases,
        ({ version }) => version,
        context,
        'Release history versions must be unique',
      );
      addDescendingVersionIssues(releases, ({ version }) => version, context);
    }),
}).superRefine(validatePackageType);

export const releaseHistoryResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseHistorySchemaV1,
);

export const publicReleaseHistoryItemSchemaV2 = z.object({
  ...publicReleaseSummarySchemaV1.shape,
  availability: registryReleaseAvailabilitySchemaV1,
});

export const publicReleaseHistorySchemaV2 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  releases: z.array(publicReleaseHistoryItemSchemaV2)
    .min(1)
    .superRefine((releases, context) => {
      addDuplicateIssues(
        releases,
        ({ version }) => version,
        context,
        'Release history versions must be unique',
      );
      addDescendingVersionIssues(releases, ({ version }) => version, context);
    }),
}).superRefine(validatePackageType);

export const releaseHistoryResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopRegistryReleaseHistoryResponseSchemaVersion,
  publicReleaseHistorySchemaV2,
);

export const releaseHistoryResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseHistoryResponseSchemaVersion,
  dataSchema: publicReleaseHistorySchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    releaseHistoryResponseEnvelopeSchemaV1,
    releaseHistoryResponseEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        ...persisted.data,
        releases: persisted.data.releases.map((release) => ({
          ...release,
          availability: 'available' as const,
        })),
      }
    : persisted.data,
});

export const publicReleaseRelationMapSchemaV1 = z.record(
  z.string().min(1),
  semverRangeSchema,
).superRefine((relations, context) => {
  for (const targetId of Object.keys(relations)) {
    if (!resolutionNodeIdSchemaV1.safeParse(targetId).success) {
      context.addIssue({
        code: 'custom',
        path: [targetId],
        message: 'Relation target must be a known CardComponent or package ID',
      });
    }
  }
});

export const publicReleaseEntrySchemaV1 = z.object({
  entryId: entryIdSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
  ordinal: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  defaultEnabled: z.boolean(),
});

export const publicReleaseEntriesSchemaV1 = z.array(publicReleaseEntrySchemaV1)
  .min(1)
  .max(DYMOD_MAX_ARCHIVE_ENTRIES - 1)
  .superRefine((entries, context) => {
    addDuplicateIssues(
      entries,
      ({ entryId }) => entryId,
      context,
      'Public release entry IDs must be unique',
    );
    const nextOrdinal = { worldbook: 0, regex: 0 };
    let currentGroup = 0;
    entries.forEach((entry, index) => {
      const group = entry.kind === 'regex' ? 'regex' : 'worldbook';
      const groupIndex = group === 'worldbook' ? 0 : 1;
      if (groupIndex < currentGroup || entry.ordinal !== nextOrdinal[group]) {
        context.addIssue({
          code: 'custom',
          path: [index, 'ordinal'],
          message: 'Release entries must use contiguous worldbook then regex order',
        });
      }
      currentGroup = groupIndex;
      nextOrdinal[group] += 1;
    });
  });

export const publicReleaseAssetSchemaV1 = z.object({
  assetId: assetIdSchema,
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  byteLength: z.number().int().positive().safe(),
  url: z.url().startsWith('https://').max(2_048),
}).superRefine((asset, context) => {
  if (asset.blobId !== `sha256:${asset.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'Public asset blob ID must match its SHA-256',
    });
  }
});

export { registryArtifactDownloadPathSchemaV1 as sameOriginWorkshopApiUrlSchemaV1 } from './routes';

export const artifactDownloadMetadataSchemaV1 = z.object({
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
  contentType: z.literal('application/octet-stream'),
  downloadUrl: registryArtifactDownloadPathSchemaV1,
});

export const publicReleaseArtifactSchemaV2 = z.object({
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
  contentType: z.literal('application/octet-stream'),
  downloadUrl: registryArtifactDownloadPathSchemaV1.nullable(),
});

export const publicReleaseAssetsSchemaV1 = z.array(publicReleaseAssetSchemaV1)
  .max(MAX_PUBLIC_RELEASE_ASSET_ITEMS)
  .superRefine((assets, context) => {
    addDuplicateIssues(
      assets,
      ({ assetId }) => assetId,
      context,
      'Public release asset IDs must be unique',
    );
    addDuplicateIssues(
      assets,
      ({ path }) => path,
      context,
      'Public release asset paths must be unique',
    );
    addDuplicateIssues(
      assets,
      ({ blobId }) => blobId,
      context,
      'Public release Blob IDs must be unique',
    );
    addDuplicateIssues(
      assets,
      ({ sha256 }) => sha256,
      context,
      'Public release asset hashes must be unique',
    );
    addDuplicateIssues(
      assets,
      ({ url }) => url,
      context,
      'Public release asset URLs must be unique',
    );
    assets.forEach((asset, index) => {
      if (index === 0 || assets[index - 1].assetId < asset.assetId) return;
      context.addIssue({
        code: 'custom',
        path: [index, 'assetId'],
        message: 'Public release assets must use ascending asset ID order',
      });
    });
  });

export const publicReleaseContentCountsSchemaV1 = z.object({
  worldbook: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  character: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  regex: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  assets: z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
}).superRefine((counts, context) => {
  const entryCount = counts.worldbook + counts.character + counts.regex;
  if (entryCount < 1 || entryCount > DYMOD_MAX_ARCHIVE_ENTRIES - 1) {
    context.addIssue({
      code: 'custom',
      message: 'Public release entry counts must describe one legal archive',
    });
  }
});

export const publicReleaseRelationCountsSchemaV1 = z.object({
  dependencies: z.number().int().positive().safe(),
  conflicts: z.number().int().nonnegative().safe(),
});

/**
 * The public detail shell is intentionally small. README, entry inventory, and
 * asset inventory use separately bounded projections below and never ride in
 * the initial detail/RSC payload.
 */
export const publicReleaseOverviewSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  contentCounts: publicReleaseContentCountsSchemaV1,
  relationCounts: publicReleaseRelationCountsSchemaV1,
  hasReadme: z.boolean(),
  artifact: artifactDownloadMetadataSchemaV1,
  signingKeyId: dymodKeyIdSchema,
  publishedAt: z.iso.datetime({ offset: true }),
}).superRefine(validatePackageType);

/** @deprecated Use publicReleaseOverviewSchemaV1. */
export const publicExactReleaseDetailSchemaV1 = publicReleaseOverviewSchemaV1;

export const publicReleaseOverviewSchemaV2 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  contentCounts: publicReleaseContentCountsSchemaV1,
  relationCounts: publicReleaseRelationCountsSchemaV1,
  hasReadme: z.boolean(),
  artifact: publicReleaseArtifactSchemaV2,
  publishedAt: z.iso.datetime({ offset: true }),
}).superRefine((release, context) => {
  validatePackageType(release, context);
  const hasDownloadUrl = release.artifact.downloadUrl !== null;
  if (
    (release.availability === 'available' && !hasDownloadUrl)
    || (release.availability === 'yanked' && hasDownloadUrl)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['artifact', 'downloadUrl'],
      message: 'Artifact download availability must match the release status',
    });
  }
});

export const publicExactReleaseDetailSchemaV2 = publicReleaseOverviewSchemaV2;

export const exactReleaseDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicExactReleaseDetailSchemaV1,
);

export const exactReleaseDetailResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopRegistryExactReleaseResponseSchemaVersion,
  publicExactReleaseDetailSchemaV2,
);

function migratePublicReleaseOverviewV1(
  release: z.infer<typeof publicReleaseOverviewSchemaV1>,
): z.infer<typeof publicReleaseOverviewSchemaV2> {
  const { signingKeyId, ...current } = release;
  void signingKeyId;
  return publicReleaseOverviewSchemaV2.parse({
    ...current,
    availability: 'available',
  });
}

export const exactReleaseDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryExactReleaseResponseSchemaVersion,
  dataSchema: publicExactReleaseDetailSchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    exactReleaseDetailResponseEnvelopeSchemaV1,
    exactReleaseDetailResponseEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? migratePublicReleaseOverviewV1(persisted.data)
    : persisted.data,
});

const publicReleasePartitionIdentityShapeV1 = {
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
} as const;

const boundedPublicReadmeSchemaV1 = normalizedTextSchema.nullable().refine(
  (readme) => (
    readme === null || new TextEncoder().encode(readme).byteLength <= DYMOD_MAX_README_BYTES
  ),
  'Public release README exceeds its UTF-8 byte limit',
);

const boundedPublicReadmePreviewSchemaV1 = normalizedTextSchema.nullable().refine(
  (readme) => (
    readme === null
    || new TextEncoder().encode(readme).byteLength
      <= MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES
  ),
  'Public release README preview exceeds its UTF-8 byte limit',
);

export const publicReleaseReadmeSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  preview: boundedPublicReadmePreviewSchemaV1,
  previewTruncated: z.boolean(),
  rawUrl: registryReleaseReadmeRawPathSchemaV1,
  allowedImageUrls: z.array(z.url().startsWith('https://').max(2_048))
    .max(MAX_PUBLIC_RELEASE_ASSET_ITEMS)
    .superRefine((urls, context) => {
      addDuplicateIssues(
        urls,
        (url) => url,
        context,
        'Public README image allowlist URLs must be unique',
      );
    }),
});

export const publicReleaseReadmeSourceSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  readme: boundedPublicReadmeSchemaV1,
});

export const releaseReadmeResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseReadmeSchemaV1,
);

export const releaseReadmeResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicReleaseReadmeSchemaV1,
  persistedSchema: releaseReadmeResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicReleaseEntriesProjectionSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  entries: publicReleaseEntriesSchemaV1,
});

export const releaseEntriesResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseEntriesProjectionSchemaV1,
);

export const releaseEntriesResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicReleaseEntriesProjectionSchemaV1,
  persistedSchema: releaseEntriesResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicReleaseAssetsProjectionSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  assets: publicReleaseAssetsSchemaV1,
});

export const releaseAssetsResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseAssetsProjectionSchemaV1,
);

export const releaseAssetsResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicReleaseAssetsProjectionSchemaV1,
  persistedSchema: releaseAssetsResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicReleaseRelationItemSchemaV1 = z.object({
  targetId: resolutionNodeIdSchemaV1,
  range: semverRangeSchema,
});

const publicReleaseRelationPreviewItemsSchemaV1 = z.array(
  publicReleaseRelationItemSchemaV1,
).max(MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS).superRefine((items, context) => {
  addDuplicateIssues(
    items,
    ({ targetId }) => targetId,
    context,
    'Public release relation target IDs must be unique',
  );
  items.forEach((item, index) => {
    if (index === 0 || compareBinaryText(items[index - 1].targetId, item.targetId) < 0) return;
    context.addIssue({
      code: 'custom',
      path: [index, 'targetId'],
      message: 'Public release relations must use ascending target ID order',
    });
  });
});

export const publicReleaseRelationsProjectionSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  dependencies: publicReleaseRelationPreviewItemsSchemaV1,
  conflicts: publicReleaseRelationPreviewItemsSchemaV1,
  truncated: z.boolean(),
  completeArtifactUrl: registryArtifactDownloadPathSchemaV1,
}).superRefine((projection, context) => {
  if (
    projection.dependencies.length + projection.conflicts.length
      > MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Public release relation preview exceeds its item limit',
    });
  }
  const dependencyIds = new Set(projection.dependencies.map(({ targetId }) => targetId));
  projection.conflicts.forEach(({ targetId }, index) => {
    if (!dependencyIds.has(targetId)) return;
    context.addIssue({
      code: 'custom',
      path: ['conflicts', index, 'targetId'],
      message: 'A release target cannot be both a dependency and a conflict',
    });
  });
});

export const publicReleaseRelationsProjectionSchemaV2 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  availability: registryReleaseAvailabilitySchemaV1,
  dependencies: publicReleaseRelationPreviewItemsSchemaV1,
  conflicts: publicReleaseRelationPreviewItemsSchemaV1,
  truncated: z.boolean(),
  completeArtifactUrl: registryArtifactDownloadPathSchemaV1.nullable(),
}).superRefine((projection, context) => {
  if (
    projection.dependencies.length + projection.conflicts.length
      > MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Public release relation preview exceeds its item limit',
    });
  }
  const dependencyIds = new Set(projection.dependencies.map(({ targetId }) => targetId));
  projection.conflicts.forEach(({ targetId }, index) => {
    if (!dependencyIds.has(targetId)) return;
    context.addIssue({
      code: 'custom',
      path: ['conflicts', index, 'targetId'],
      message: 'A release target cannot be both a dependency and a conflict',
    });
  });
  const hasArtifactUrl = projection.completeArtifactUrl !== null;
  if (
    (projection.availability === 'available' && !hasArtifactUrl)
    || (projection.availability === 'yanked' && hasArtifactUrl)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['completeArtifactUrl'],
      message: 'Complete artifact availability must match the release status',
    });
  }
});

export const releaseRelationsResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseRelationsProjectionSchemaV1,
);

export const releaseRelationsResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopRegistryReleaseRelationsResponseSchemaVersion,
  publicReleaseRelationsProjectionSchemaV2,
);

export const releaseRelationsResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseRelationsResponseSchemaVersion,
  dataSchema: publicReleaseRelationsProjectionSchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    releaseRelationsResponseEnvelopeSchemaV1,
    releaseRelationsResponseEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        ...persisted.data,
        availability: 'available' as const,
      }
    : persisted.data,
});

export const publicPackageDetailSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: publicExactReleaseDetailSchemaV1,
}).superRefine((detail, context) => {
  validatePackageType(detail, context);
  validatePublisherProjection(detail, context);
  if (
    detail.latestRelease.packageId !== detail.packageId
    || detail.latestRelease.type !== detail.type
  ) {
    context.addIssue({
      code: 'custom',
      path: ['latestRelease'],
      message: 'Latest release must match the package detail identity',
    });
  }
});

export const packageDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicPackageDetailSchemaV1,
);

export const publicPackageDetailSchemaV2 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: publicReleaseOverviewSchemaV2.nullable(),
}).superRefine((detail, context) => {
  validatePackageType(detail, context);
  validatePublisherProjection(detail, context);
  if (detail.latestRelease === null) return;
  if (
    detail.latestRelease.packageId !== detail.packageId
    || detail.latestRelease.type !== detail.type
    || detail.latestRelease.availability !== 'available'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['latestRelease'],
      message: 'Latest release must be the highest available package release',
    });
  }
});

export const packageDetailResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopRegistryPackageDetailResponseSchemaVersion,
  publicPackageDetailSchemaV2,
);

export const packageDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryPackageDetailResponseSchemaVersion,
  dataSchema: publicPackageDetailSchemaV2,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    packageDetailResponseEnvelopeSchemaV1,
    packageDetailResponseEnvelopeSchemaV2,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? {
        ...persisted.data,
        latestRelease: migratePublicReleaseOverviewV1(
          persisted.data.latestRelease,
        ),
      }
    : persisted.data,
});

export const publicPublisherDetailSchemaV1 = z.object({
  ...publicPublisherSummarySchemaV1.shape,
});

export const publisherDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicPublisherDetailSchemaV1,
);

export const publisherDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicPublisherDetailSchemaV1,
  persistedSchema: publisherDetailResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const availableVersionsSchemaV1 = z.array(packageVersionSchema)
  .min(1)
  .max(MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS)
  .superRefine((versions, context) => {
    addDuplicateIssues(
      versions,
      (version) => version,
      context,
      'Registry target versions must be unique',
    );
    addDescendingVersionIssues(versions, (version) => version, context);
  });

const registryTargetVersionProjectionShapeV1 = {
  availableVersions: availableVersionsSchemaV1,
  availableVersionsTruncated: z.boolean(),
} as const;

const registryTargetCoreDependencyPathSchemaV1 = z.array(
  dependencyDeclarationSchemaV1,
).max(MAX_REGISTRY_TARGET_CORE_PATH_STEPS);

const validateRegistryTargetProjection = (
  target: Readonly<{
    targetId: string;
    availableVersions: readonly string[];
    availableVersionsTruncated: boolean;
    knownCoreDependencyPath: readonly z.infer<typeof dependencyDeclarationSchemaV1>[];
  }>,
  context: z.RefinementCtx,
) => {
  if (
    target.availableVersionsTruncated
    && target.availableVersions.length !== MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS
  ) {
    context.addIssue({
      code: 'custom',
      path: ['availableVersionsTruncated'],
      message: 'A truncated version projection must fill the bounded version page',
    });
  }

  if (target.targetId === 'daoyuan.core') {
    if (target.knownCoreDependencyPath.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['knownCoreDependencyPath'],
        message: 'The daoyuan.core target must use an empty root dependency path',
      });
    }
    return;
  }

  if (
    target.knownCoreDependencyPath.length === 0
    || target.knownCoreDependencyPath[0]?.declaredById !== target.targetId
    || target.knownCoreDependencyPath.at(-1)?.targetId !== 'daoyuan.core'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['knownCoreDependencyPath'],
      message: 'Registry target dependency paths must connect the target to daoyuan.core',
    });
    return;
  }

  const visitedNodeIds = new Set([target.targetId]);
  target.knownCoreDependencyPath.forEach((declaration, index) => {
    const previous = target.knownCoreDependencyPath[index - 1];
    if (previous && previous.targetId !== declaration.declaredById) {
      context.addIssue({
        code: 'custom',
        path: ['knownCoreDependencyPath', index],
        message: 'Registry target dependency path declarations must form one chain',
      });
    }
    if (visitedNodeIds.has(declaration.targetId)) {
      context.addIssue({
        code: 'custom',
        path: ['knownCoreDependencyPath', index, 'targetId'],
        message: 'Registry target dependency paths cannot revisit a node',
      });
    }
    visitedNodeIds.add(declaration.targetId);
  });
};

const cardComponentRegistryTargetSchemaV1 = z.object({
  kind: z.literal('component'),
  targetId: cardComponentIdSchemaV1,
  displayName: displayLabelSchema,
  ...registryTargetVersionProjectionShapeV1,
  knownCoreDependencyPath: registryTargetCoreDependencyPathSchemaV1,
}).superRefine(validateRegistryTargetProjection);

const packageRegistryTargetSchemaV1 = z.object({
  kind: z.literal('package'),
  targetId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  latestRelease: publicReleaseSummarySchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  ...registryTargetVersionProjectionShapeV1,
  knownCoreDependencyPath: registryTargetCoreDependencyPathSchemaV1,
}).superRefine((target, context) => {
  validateRegistryTargetProjection(target, context);
  if (target.latestRelease.version !== target.availableVersions[0]) {
    context.addIssue({
      code: 'custom',
      path: ['latestRelease', 'version'],
      message: 'Registry target latest release must head the available version page',
    });
  }
  const packageProjection = { packageId: target.targetId, ...target };
  validatePackageType(packageProjection, context);
  validatePublisherProjection(packageProjection, context);
  if (target.availableVersions[0] !== target.latestRelease.version) {
    context.addIssue({
      code: 'custom',
      path: ['availableVersions'],
      message: 'Registry target latest release must be its highest available version',
    });
  }
});

export const registryTargetSchemaV1 = z.discriminatedUnion('kind', [
  cardComponentRegistryTargetSchemaV1,
  packageRegistryTargetSchemaV1,
]);

export const registryTargetsResponseDataSchemaV1 = z.object({
  targets: z.array(registryTargetSchemaV1)
    .max(MAX_REGISTRY_TARGETS_PAGE_SIZE)
    .superRefine((targets, context) => {
    addDuplicateIssues(
      targets,
      ({ kind, targetId }) => `${kind}:${targetId}`,
      context,
      'Registry target identities must be unique',
    );
    targets.forEach((target, index) => {
      if (
        index === 0
        || compareBinaryText(targets[index - 1].targetId, target.targetId) < 0
      ) return;
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Registry targets must use ascending binary target ID order',
      });
    });
  }),
  nextCursor: opaqueRegistryCursorSchemaV1.nullable(),
});

export const registryTargetsResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  registryTargetsResponseDataSchemaV1,
);

export const registryTargetsResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: registryTargetsResponseDataSchemaV1,
  persistedSchema: registryTargetsResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const artifactDownloadResponseDataSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifact: artifactDownloadMetadataSchemaV1,
  signingKeyId: dymodKeyIdSchema,
});

export const artifactDownloadResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  artifactDownloadResponseDataSchemaV1,
);

export const artifactDownloadResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: artifactDownloadResponseDataSchemaV1,
  persistedSchema: artifactDownloadResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type PackageListQueryScopeV1 = z.infer<typeof packageListQueryScopeSchemaV1>;
export type PackageListQueryScopeInputV1 = z.input<typeof packageListQueryScopeSchemaV1>;
export type PackageListQueryV1 = z.infer<typeof packageListQueryEnvelopeSchemaV1>;
export type PublisherPackageListQueryV1 = z.infer<
  typeof publisherPackageListQueryEnvelopeSchemaV1
>;
export type RegistryTargetsQueryV1 = z.infer<typeof registryTargetsQueryEnvelopeSchemaV1>;
export type RegistryTargetsResponseDataV1 = z.infer<
  typeof registryTargetsResponseDataSchemaV1
>;
export type PublicPublisherSummaryV1 = z.infer<typeof publicPublisherSummarySchemaV1>;
export type PublicReleaseSummaryV1 = z.infer<typeof publicReleaseSummarySchemaV1>;
export type PublicPackageListItemV1 = z.infer<typeof publicPackageListItemSchemaV1>;
export type PackageListResponseDataV1 = z.infer<typeof packageListResponseDataSchemaV1>;
export type PublicThumbnailV1 = z.infer<typeof publicThumbnailSchemaV1>;
export type PublicPackageListItemV2 = z.infer<typeof publicPackageListItemSchemaV2>;
export type PackageListResponseDataV2 = z.infer<typeof packageListResponseDataSchemaV2>;
export type PublicReleaseHistoryV1 = z.infer<typeof publicReleaseHistorySchemaV1>;
export type PublicReleaseHistoryV2 = z.infer<typeof publicReleaseHistorySchemaV2>;
export type PublicReleaseEntryV1 = z.infer<typeof publicReleaseEntrySchemaV1>;
export type PublicReleaseAssetV1 = z.infer<typeof publicReleaseAssetSchemaV1>;
export type ArtifactDownloadMetadataV1 = z.infer<typeof artifactDownloadMetadataSchemaV1>;
export type PublicReleaseContentCountsV1 = z.infer<
  typeof publicReleaseContentCountsSchemaV1
>;
export type PublicReleaseRelationCountsV1 = z.infer<
  typeof publicReleaseRelationCountsSchemaV1
>;
export type PublicReleaseOverviewV1 = z.infer<typeof publicReleaseOverviewSchemaV1>;
export type PublicExactReleaseDetailV1 = z.infer<typeof publicExactReleaseDetailSchemaV1>;
export type PublicReleaseOverviewV2 = z.infer<typeof publicReleaseOverviewSchemaV2>;
export type PublicExactReleaseDetailV2 = z.infer<typeof publicExactReleaseDetailSchemaV2>;
export type PublicReleaseReadmeV1 = z.infer<typeof publicReleaseReadmeSchemaV1>;
export type PublicReleaseReadmeSourceV1 = z.infer<
  typeof publicReleaseReadmeSourceSchemaV1
>;
export type PublicReleaseEntriesV1 = z.infer<
  typeof publicReleaseEntriesProjectionSchemaV1
>;
export type PublicReleaseAssetsV1 = z.infer<
  typeof publicReleaseAssetsProjectionSchemaV1
>;
export type PublicReleaseRelationsV1 = z.infer<
  typeof publicReleaseRelationsProjectionSchemaV1
>;
export type PublicReleaseRelationsV2 = z.infer<
  typeof publicReleaseRelationsProjectionSchemaV2
>;
export type PublicPackageDetailV1 = z.infer<typeof publicPackageDetailSchemaV1>;
export type PublicPackageDetailV2 = z.infer<typeof publicPackageDetailSchemaV2>;
export type PublicPublisherDetailV1 = z.infer<typeof publicPublisherDetailSchemaV1>;
export type RegistryTargetV1 = z.infer<typeof registryTargetSchemaV1>;
export type ArtifactDownloadResponseDataV1 = z.infer<
  typeof artifactDownloadResponseDataSchemaV1
>;
