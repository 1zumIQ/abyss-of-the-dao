import { registryArtifactDownloadPathSchemaV1 } from '@daoyuan/domain/registry/artifact-download';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import semver from 'semver';
import { z } from 'zod';

import { workshopImageBlurDataUrlSchema } from '@daoyuan/domain/assets';
import {
  assetIdSchema,
  blobIdSchema,
  displayLabelSchema,
  entryIdSchema,
  normalizedTextSchema,
  packageSummarySchema,
  packageTitleSchema,
  sha256Schema,
  assetPathSchemaV1,
  WORKSHOP_ENTRY_KINDS,
  workshopEntryOrderGroup,
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content';
import {
  workshopPackageTagIdSchema,
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
  DYMOD_MAX_ARCHIVE_ENTRIES,
  DYMOD_MAX_README_BYTES,
} from '@daoyuan/domain/dymod/build-profile';
import {
  cardComponentIdSchemaV1,
  dependencyDeclarationSchemaV1,
  packageIdSchemaV1,
  packageTypeSchemaV1,
  resolutionNodeIdSchemaV1,
} from '@daoyuan/domain/resolution/contracts';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';

import {
  registryReleaseReadmeRawPathSchemaV1,
} from './routes';
import { registryReleaseAvailabilitySchemaV1 } from '@daoyuan/domain/registry/snapshot';

export const WorkshopRegistryProtocolSchemaVersion = 1 as const;
export const WorkshopRegistryPackageListResponseSchemaVersion = 1 as const;
const WorkshopRegistryReleaseHistoryResponseSchemaVersion = 1 as const;
const WorkshopRegistryExactReleaseResponseSchemaVersion = 3 as const;
const WorkshopRegistryPackageDetailResponseSchemaVersion = 3 as const;
const WorkshopRegistryReleaseEntriesResponseSchemaVersion = 3 as const;
const WorkshopRegistryReleaseRelationsResponseSchemaVersion = 1 as const;
export const MAX_PACKAGE_LIST_PAGE_SIZE = 100;
export const DEFAULT_PACKAGE_LIST_PAGE_SIZE = 30;
export const MAX_REGISTRY_TARGETS_PAGE_SIZE = 50;
const DEFAULT_REGISTRY_TARGETS_PAGE_SIZE = 20;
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
  tag: workshopPackageTagIdSchema.nullable().default(null),
});

const packageListQueryDataSchemaV1 = z.object({
  ...packageListQueryScopeSchemaV1.shape,
  cursor: opaqueRegistryCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .default(DEFAULT_PACKAGE_LIST_PAGE_SIZE),
});

export const packageListQueryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: packageListQueryDataSchemaV1,
});

const publisherPackageListQueryDataSchemaV1 = z.object({
  query: registrySearchQuerySchemaV1.default(null),
  cursor: opaqueRegistryCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .default(DEFAULT_PACKAGE_LIST_PAGE_SIZE),
});

export const publisherPackageListQueryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publisherPackageListQueryDataSchemaV1,
});

const registryTargetsQueryDataSchemaV1 = z.object({
  query: registryTargetSearchQuerySchemaV1,
  cursor: opaqueRegistryCursorSchemaV1.nullable().default(null),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_REGISTRY_TARGETS_PAGE_SIZE)
    .default(DEFAULT_REGISTRY_TARGETS_PAGE_SIZE),
});

export const registryTargetsQueryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: registryTargetsQueryDataSchemaV1,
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
  tags: workshopPackageTagsSchema,
  publishedAt: z.iso.datetime({ offset: true }),
});

const publicDlcPackageListItemBaseSchema = z.object({
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  latestRelease: publicReleaseSummarySchemaV1,
  publisher: z.null(),
});

const publicModPackageListItemBaseSchema = z.object({
  packageId: modPackageSchemaV1.shape.id,
  type: z.literal('mod'),
  latestRelease: publicReleaseSummarySchemaV1,
  publisher: publicPublisherSummarySchemaV1,
}).superRefine(validatePublisherProjection);

const publicThumbnailSchemaV1 = z.object({
  url: z.url().startsWith('https://').max(2_048),
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  blurDataURL: workshopImageBlurDataUrlSchema,
});

const publicDlcPackageListItemSchemaV1 = z.object({
  ...publicDlcPackageListItemBaseSchema.shape,
  thumbnail: publicThumbnailSchemaV1.nullable(),
});

const publicModPackageListItemSchemaV1 = z.object({
  ...publicModPackageListItemBaseSchema.shape,
  thumbnail: publicThumbnailSchemaV1.nullable(),
}).superRefine(validatePublisherProjection);

export const publicPackageListItemSchemaV1 = z.discriminatedUnion('type', [
  publicDlcPackageListItemSchemaV1,
  publicModPackageListItemSchemaV1,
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
  WorkshopRegistryPackageListResponseSchemaVersion,
  packageListResponseDataSchemaV1,
);

const publicReleaseHistoryItemSchemaV1 = z.object({
  ...publicReleaseSummarySchemaV1.shape,
  availability: registryReleaseAvailabilitySchemaV1,
});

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

export const releaseHistoryResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseHistoryResponseSchemaVersion,
  dataSchema: publicReleaseHistorySchemaV1,
});

export const publicReleaseEntrySchemaV1 = z.object({
  entryId: entryIdSchema,
  kind: z.enum(['worldbook', 'character', 'regex']),
  ordinal: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  defaultEnabled: z.boolean(),
});

/** Release entries v3 adds Tavern Helper script entries after Regex entries. */
export const publicReleaseEntrySchemaV2 = publicReleaseEntrySchemaV1.extend({
  kind: z.enum(WORKSHOP_ENTRY_KINDS),
});

type PublicReleaseEntryOrderGroup = ReturnType<typeof workshopEntryOrderGroup>;
const PUBLIC_RELEASE_ENTRY_GROUPS: readonly PublicReleaseEntryOrderGroup[] = [
  'worldbook',
  'regex',
  'script',
];

/**
 * Release inventory order: Worldbook/Character, then Regex, then script
 * entries, each group contiguous from ordinal 0. Shipped v1/v2 entries never
 * contain scripts, so the same check keeps their original meaning.
 */
function addPublicReleaseEntryOrderIssues(
  entries: readonly Readonly<{ entryId: string; kind: PublicReleaseEntryV2['kind']; ordinal: number }>[],
  context: z.RefinementCtx,
  message: string,
): void {
  addDuplicateIssues(
    entries,
    ({ entryId }) => entryId,
    context,
    'Public release entry IDs must be unique',
  );
  const nextOrdinal: Record<PublicReleaseEntryOrderGroup, number> = { worldbook: 0, regex: 0, script: 0 };
  let currentGroup = 0;
  entries.forEach((entry, index) => {
    const group = workshopEntryOrderGroup(entry.kind);
    const groupIndex = PUBLIC_RELEASE_ENTRY_GROUPS.indexOf(group);
    if (groupIndex < currentGroup || entry.ordinal !== nextOrdinal[group]) {
      context.addIssue({
        code: 'custom',
        path: [index, 'ordinal'],
        message,
      });
    }
    currentGroup = groupIndex;
    nextOrdinal[group] += 1;
  });
}

const publicReleaseEntriesSchemaV2 = z.array(publicReleaseEntrySchemaV1)
  .max(DYMOD_MAX_ARCHIVE_ENTRIES - 1)
  .superRefine((entries, context) => addPublicReleaseEntryOrderIssues(
    entries,
    context,
    'Release entries must use contiguous worldbook then regex order',
  ));

const publicReleaseEntriesSchemaV3 = z.array(publicReleaseEntrySchemaV2)
  .max(DYMOD_MAX_ARCHIVE_ENTRIES - 1)
  .superRefine((entries, context) => addPublicReleaseEntryOrderIssues(
    entries,
    context,
    'Release entries must use contiguous worldbook, regex, then script order',
  ));

const publicReleaseEntriesSchemaV1 = publicReleaseEntriesSchemaV2.min(1);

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

const publicReleaseArtifactSchemaV1 = z.object({
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
  contentType: z.literal(DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
  downloadUrl: registryArtifactDownloadPathSchemaV1.nullable(),
});

const publicReleaseAssetsSchemaV1 = z.array(publicReleaseAssetSchemaV1)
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

const publicReleaseContentCountsSchemaV1 = z.object({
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

const publicReleaseRelationCountsSchemaV1 = z.object({
  dependencies: z.number().int().positive().safe(),
  conflicts: z.number().int().nonnegative().safe(),
});

const publicReleaseContentCountsSchemaV2 = z.object({
  ...publicReleaseContentCountsSchemaV1.shape,
  openingPresets: z.number().int().nonnegative().safe(),
}).superRefine((counts, context) => {
  const entryCount = counts.worldbook + counts.character + counts.regex;
  if (entryCount + counts.openingPresets < 1 || entryCount > DYMOD_MAX_ARCHIVE_ENTRIES - 1) {
    context.addIssue({
      code: 'custom',
      message: 'Public release entry counts must describe one legal archive',
    });
  }
});

/** Content counts v3 add the script entry count to the legal archive bound. */
const publicReleaseContentCountsSchemaV3 = z.object({
  ...publicReleaseContentCountsSchemaV1.shape,
  openingPresets: z.number().int().nonnegative().safe(),
  script: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
}).superRefine((counts, context) => {
  const entryCount = counts.worldbook + counts.character + counts.regex + counts.script;
  if (entryCount + counts.openingPresets < 1 || entryCount > DYMOD_MAX_ARCHIVE_ENTRIES - 1) {
    context.addIssue({
      code: 'custom',
      message: 'Public release entry counts must describe one legal archive',
    });
  }
});

const publicReleaseRelationCountsSchemaV2 = publicReleaseRelationCountsSchemaV1
  .safeExtend({ dependencies: z.number().int().nonnegative().safe() });

/**
 * The public detail shell is intentionally small. README, entry inventory, and
 * asset inventory use separately bounded projections below and never ride in
 * the initial detail/RSC payload.
 */
const publicReleaseOverviewSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  contentCounts: publicReleaseContentCountsSchemaV1,
  relationCounts: publicReleaseRelationCountsSchemaV1,
  hasReadme: z.boolean(),
  artifact: publicReleaseArtifactSchemaV1,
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

export const publicReleaseOverviewSchemaV2 = publicReleaseOverviewSchemaV1.safeExtend({
  contentCounts: publicReleaseContentCountsSchemaV2,
  relationCounts: publicReleaseRelationCountsSchemaV2,
});

/** Overview v3 counts script entries; v1/v2 releases never contained scripts. */
export const publicReleaseOverviewSchemaV3 = publicReleaseOverviewSchemaV2.safeExtend({
  contentCounts: publicReleaseContentCountsSchemaV3,
});

const publicExactReleaseDetailSchemaV1 = publicReleaseOverviewSchemaV1;
const publicExactReleaseDetailSchemaV2 = publicReleaseOverviewSchemaV2;
/** @alias An exact release detail shares the release overview shape. */
export const publicExactReleaseDetailSchemaV3 = publicReleaseOverviewSchemaV3;

const exactReleaseDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  publicExactReleaseDetailSchemaV1,
);

const exactReleaseDetailResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  publicExactReleaseDetailSchemaV2,
);

const exactReleaseDetailResponseEnvelopeSchemaV3 = createEnvelopeSchema(
  WorkshopRegistryExactReleaseResponseSchemaVersion,
  publicExactReleaseDetailSchemaV3,
);

function migratePublicReleaseOverviewV1(
  release: PublicReleaseOverviewV1,
): PublicReleaseOverviewV2 {
  return {
    ...release,
    contentCounts: { ...release.contentCounts, openingPresets: 0 },
  };
}

function migratePublicReleaseOverviewV2(
  release: PublicReleaseOverviewV2,
): PublicReleaseOverviewV3 {
  return {
    ...release,
    contentCounts: { ...release.contentCounts, script: 0 },
  };
}

export const exactReleaseDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryExactReleaseResponseSchemaVersion,
  dataSchema: publicExactReleaseDetailSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    exactReleaseDetailResponseEnvelopeSchemaV1,
    exactReleaseDetailResponseEnvelopeSchemaV2,
    exactReleaseDetailResponseEnvelopeSchemaV3,
  ]),
  migrate: (envelope) => {
    switch (envelope.schemaVersion) {
      case 1:
        return migratePublicReleaseOverviewV2(migratePublicReleaseOverviewV1(envelope.data));
      case 2:
        return migratePublicReleaseOverviewV2(envelope.data);
      default:
        return envelope.data;
    }
  },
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

const publicReleaseEntriesProjectionSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  entries: publicReleaseEntriesSchemaV1,
});

const releaseEntriesResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseEntriesProjectionSchemaV1,
);

const publicReleaseEntriesProjectionSchemaV2 = publicReleaseEntriesProjectionSchemaV1
  .safeExtend({ entries: publicReleaseEntriesSchemaV2 });

export const publicReleaseEntriesProjectionSchemaV3 = publicReleaseEntriesProjectionSchemaV1
  .extend({ entries: publicReleaseEntriesSchemaV3 });

const releaseEntriesResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  publicReleaseEntriesProjectionSchemaV2,
);

const releaseEntriesResponseEnvelopeSchemaV3 = createEnvelopeSchema(
  WorkshopRegistryReleaseEntriesResponseSchemaVersion,
  publicReleaseEntriesProjectionSchemaV3,
);

/** v1/v2 entries are a script-free subset of v3, so they keep their meaning unchanged. */
export const releaseEntriesResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseEntriesResponseSchemaVersion,
  dataSchema: publicReleaseEntriesProjectionSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    releaseEntriesResponseEnvelopeSchemaV1,
    releaseEntriesResponseEnvelopeSchemaV2,
    releaseEntriesResponseEnvelopeSchemaV3,
  ]),
  migrate: (envelope) => envelope.data,
});

export const publicReleaseAssetsProjectionSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  assets: publicReleaseAssetsSchemaV1,
});

export const releaseAssetsResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicReleaseAssetsProjectionSchemaV1,
);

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

export const releaseRelationsResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseRelationsResponseSchemaVersion,
  dataSchema: publicReleaseRelationsProjectionSchemaV1,
});

const publicPackageDetailSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: publicReleaseOverviewSchemaV1.nullable(),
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

const publicPackageDetailSchemaV2 = publicPackageDetailSchemaV1.safeExtend({
  latestRelease: publicReleaseOverviewSchemaV2.nullable(),
});

export const publicPackageDetailSchemaV3 = publicPackageDetailSchemaV1.safeExtend({
  latestRelease: publicReleaseOverviewSchemaV3.nullable(),
});

const packageDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  publicPackageDetailSchemaV1,
);

const packageDetailResponseEnvelopeSchemaV2 = createEnvelopeSchema(
  2,
  publicPackageDetailSchemaV2,
);

const packageDetailResponseEnvelopeSchemaV3 = createEnvelopeSchema(
  WorkshopRegistryPackageDetailResponseSchemaVersion,
  publicPackageDetailSchemaV3,
);

export const packageDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryPackageDetailResponseSchemaVersion,
  dataSchema: publicPackageDetailSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    packageDetailResponseEnvelopeSchemaV1,
    packageDetailResponseEnvelopeSchemaV2,
    packageDetailResponseEnvelopeSchemaV3,
  ]),
  migrate: (envelope) => {
    switch (envelope.schemaVersion) {
      case 1: {
        const { latestRelease } = envelope.data;
        return {
          ...envelope.data,
          latestRelease: latestRelease === null
            ? null
            : migratePublicReleaseOverviewV2(migratePublicReleaseOverviewV1(latestRelease)),
        };
      }
      case 2: {
        const { latestRelease } = envelope.data;
        return {
          ...envelope.data,
          latestRelease: latestRelease === null ? null : migratePublicReleaseOverviewV2(latestRelease),
        };
      }
      default:
        return envelope.data;
    }
  },
});

export const publicPublisherDetailSchemaV1 = z.object({
  ...publicPublisherSummarySchemaV1.shape,
});

export const publisherDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicPublisherDetailSchemaV1,
);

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

export type PackageListQueryScopeV1 = z.infer<typeof packageListQueryScopeSchemaV1>;
export type PackageListQueryV1 = z.infer<typeof packageListQueryCodec.currentSchema>;
export type PublisherPackageListQueryV1 = z.infer<
  typeof publisherPackageListQueryCodec.currentSchema
>;
export type RegistryTargetsQueryV1 = z.infer<typeof registryTargetsQueryCodec.currentSchema>;
export type RegistryTargetsResponseDataV1 = z.infer<
  typeof registryTargetsResponseDataSchemaV1
>;
export type PublicPublisherSummaryV1 = z.infer<typeof publicPublisherSummarySchemaV1>;
export type PublicPackageListItemV1 = z.infer<typeof publicPackageListItemSchemaV1>;
export type PackageListResponseDataV1 = z.infer<typeof packageListResponseDataSchemaV1>;
export type PublicThumbnailV1 = z.infer<typeof publicThumbnailSchemaV1>;
export type PublicReleaseHistoryV1 = z.infer<typeof publicReleaseHistorySchemaV1>;
export type PublicReleaseEntryV1 = z.infer<typeof publicReleaseEntrySchemaV1>;
export type PublicReleaseEntryV2 = z.infer<typeof publicReleaseEntrySchemaV2>;
type PublicReleaseOverviewV1 = z.infer<typeof publicReleaseOverviewSchemaV1>;
export type PublicReleaseOverviewV2 = z.infer<typeof publicReleaseOverviewSchemaV2>;
export type PublicReleaseOverviewV3 = z.infer<typeof publicReleaseOverviewSchemaV3>;
export type PublicExactReleaseDetailV3 = z.infer<typeof publicExactReleaseDetailSchemaV3>;
export type PublicReleaseReadmeV1 = z.infer<typeof publicReleaseReadmeSchemaV1>;
export type PublicReleaseReadmeSourceV1 = z.infer<
  typeof publicReleaseReadmeSourceSchemaV1
>;
export type PublicReleaseEntriesV3 = z.infer<
  typeof publicReleaseEntriesProjectionSchemaV3
>;
export type PublicReleaseAssetsV1 = z.infer<
  typeof publicReleaseAssetsProjectionSchemaV1
>;
export type PublicReleaseRelationsV1 = z.infer<
  typeof publicReleaseRelationsProjectionSchemaV1
>;
export type PublicPackageDetailV3 = z.infer<typeof publicPackageDetailSchemaV3>;
export type PublicPublisherDetailV1 = z.infer<typeof publicPublisherDetailSchemaV1>;
export type RegistryTargetV1 = z.infer<typeof registryTargetSchemaV1>;
