import { MAX_REGISTRY_SEARCH_QUERY_CHARS } from './search-limits';
import {
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
} from '@daoyuan/domain/registry/artifact-download';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/domain/readme-preview/limits';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import semver from 'semver';
import * as z from 'zod';
import {
  isBuiltinDlc,
  isWorkshopPackageIdOfPublisher,
  WORKSHOP_PACKAGE_TYPES,
  workshopPackageTypeOf,
  type WorkshopPackageType,
} from '@daoyuan/content/workshop-identity';

import {
  WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES,
  normalizedPrivateImageMetadataSchemaV1,
} from '@daoyuan/domain/assets';
import { refineNormalizedImageBlobId } from '@daoyuan/domain/normalized-image';
import { imageBlurDataUrlSchema } from '@daoyuan/content/images';
import {
  assetIdSchema,
  blobIdSchema,
  displayLabelSchema,
  entryIdSchema,
  packageSummarySchema,
  packageTitleSchema,
  sha256Schema,
  assetPathSchemaV1,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { normalizedTextSchema, compareBinaryText } from '@daoyuan/schema/text';
import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageTypeSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindsAt,
  workshopEntryKindSchemaAt,
  workshopEntryKindShapeAt,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_ORDER_GROUPS,
  workshopEntryOrderGroup,
  type WorkshopEntryOrderGroup,
} from '@daoyuan/domain/entry-content/facts';
import {
  workshopPackageTagIdSchema,
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_MAX_ARCHIVE_ENTRIES,
  DYMOD_MAX_README_BYTES,
  dymodArtifactByteLengthSchema,
} from '@daoyuan/domain/dymod/build-profile';
import { dependencyDeclarationSchemaV1 } from '@daoyuan/domain/resolution/contracts';
import { resolverNodeIdSchema } from '@daoyuan/domain/card-manifest';
import { DAOYUAN_CORE_ID, isHistoricalCardComponentId } from '@daoyuan/domain/resolution/historical-relations';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';

import {
  registryReleaseReadmeRawPathSchemaV1,
} from './routes';
import {
  registryReleaseAvailabilitySchemaV1,
  type RegistryReleaseAvailability,
} from '@daoyuan/domain/registry/release-availability';

export const WorkshopRegistryProtocolSchemaVersion = 1 as const;
export const WorkshopRegistryPackageListResponseSchemaVersion = 1 as const;
const WorkshopRegistryReleaseHistoryResponseSchemaVersion = 1 as const;
const WorkshopRegistryExactReleaseResponseSchemaVersion = 4 as const;
const WorkshopRegistryPackageDetailResponseSchemaVersion = 4 as const;
const WorkshopRegistryReleaseEntriesResponseSchemaVersion = 4 as const;
const WorkshopRegistryReleaseRelationsResponseSchemaVersion = 2 as const;
const WorkshopRegistryTargetsResponseSchemaVersion = 2 as const;
export const MAX_PACKAGE_LIST_PAGE_SIZE = 100;
export const DEFAULT_PACKAGE_LIST_PAGE_SIZE = 30;
export const MAX_REGISTRY_TARGETS_PAGE_SIZE = 50;
const DEFAULT_REGISTRY_TARGETS_PAGE_SIZE = 20;
export const MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS = 32;
export const MAX_REGISTRY_TARGET_CORE_PATH_STEPS = 64;
export const MAX_REGISTRY_CURSOR_CHARS = 1_024;
export const MAX_PUBLIC_RELEASE_ASSET_ITEMS = WORKSHOP_DYMOD_LIMITS.imageCount;
export const MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS = 50;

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

export const addDescendingVersionIssues = <Value>(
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

function isoInstantSortKey(value: string) {
  return {
    milliseconds: Date.parse(value),
    fraction: (value.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/u)?.[1].slice(3) ?? '').replace(/0+$/u, ''),
  };
}

function compareIsoInstantKeys(left: ReturnType<typeof isoInstantSortKey>, right: ReturnType<typeof isoInstantSortKey>): number {
  if (left.milliseconds !== right.milliseconds) return left.milliseconds < right.milliseconds ? -1 : 1;
  return left.fraction < right.fraction ? -1 : Number(left.fraction > right.fraction);
}

/** A directory lists the newest latest release first, then ascending package IDs. */
export function directoryOrderKey(packageId: string, latestPublishedAt: string) {
  return { packageId, publishedAt: isoInstantSortKey(latestPublishedAt) };
}

export function compareDirectoryOrder(
  left: ReturnType<typeof directoryOrderKey>,
  right: ReturnType<typeof directoryOrderKey>,
): number {
  return compareIsoInstantKeys(right.publishedAt, left.publishedAt)
    || compareBinaryText(left.packageId, right.packageId);
}

export const validatePackageType = (
  value: Readonly<{ packageId: string; type: WorkshopPackageType }>,
  context: z.RefinementCtx,
) => {
  if (workshopPackageTypeOf(value.packageId) !== value.type) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its public package ID',
    });
  }
};

export const validatePublisherProjection = (
  value: Readonly<{
    packageId: string;
    type: WorkshopPackageType;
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
    || !isWorkshopPackageIdOfPublisher(value.packageId, value.publisher.publisherId)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'MOD publisher must match the publisher segment of its package ID',
    });
  }
};

function normalizeSearchText(value: string): string {
  return value.normalize('NFC').trim().replace(REGISTRY_SEARCH_WHITESPACE_PATTERN, ' ');
}

export const registrySearchQuerySchemaV1 = z.union([
  z.string().max(MAX_REGISTRY_SEARCH_QUERY_CHARS),
  z.null(),
]).transform((value) => {
  if (value === null) return null;
  const normalized = normalizeSearchText(value);
  return normalized.length === 0 ? null : normalized;
}).pipe(normalizedTextSchema.max(MAX_REGISTRY_SEARCH_QUERY_CHARS).nullable());

export const registryTargetSearchQuerySchemaV1 = z.string()
  .max(MAX_REGISTRY_SEARCH_QUERY_CHARS)
  .transform(normalizeSearchText)
  .pipe(normalizedTextSchema
    .min(2)
    .max(MAX_REGISTRY_SEARCH_QUERY_CHARS));

export const packageListTypeFilterSchemaV1 = z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]);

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

const publisherPackageListQueryDataSchemaV1 = packageListQueryDataSchemaV1.pick({
  query: true, cursor: true, limit: true,
});

export const publisherPackageListQueryCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publisherPackageListQueryDataSchemaV1,
});

const registryTargetsQueryDataSchemaV1 = publisherPackageListQueryDataSchemaV1.extend({
  query: registryTargetSearchQuerySchemaV1,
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

const publicImageUrlSchemaV1 = z.url().startsWith('https://')
  .max(WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES);

const publicThumbnailSchemaV1 = z.object({
  url: publicImageUrlSchemaV1,
  width: normalizedPrivateImageMetadataSchemaV1.shape.width,
  height: normalizedPrivateImageMetadataSchemaV1.shape.height,
  blurDataURL: imageBlurDataUrlSchema,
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

export function addPackageListIssues(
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
  const keys = items.map(({ packageId, latestRelease }) => directoryOrderKey(packageId, latestRelease.publishedAt));
  keys.forEach((key, index) => {
    if (index === 0 || compareDirectoryOrder(keys[index - 1], key) < 0) return;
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

/** A release entry that adds a physical entry, at its signed inventory slot. */
export const publicReleaseAddedEntrySchema = z.object({
  entryId: entryIdSchema,
  kind: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  operation: z.literal('add'),
  ordinal: z.number().int().nonnegative().max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe(),
  defaultEnabled: z.boolean(),
});

/**
 * A release entry that patches an existing built-in or package entry in
 * place. Its target keeps its own slot and native switch, so it has neither.
 */
export const publicReleaseReplacementEntrySchema = z.object({
  entryId: entryIdSchema,
  kind: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  operation: z.literal('replace'),
  target: workshopEntryPatchTargetSchema,
});

/** One release entry of the current entry-content version, by its operation. */
export const publicReleaseEntrySchema = z.discriminatedUnion('operation', [
  publicReleaseAddedEntrySchema,
  publicReleaseReplacementEntrySchema,
]);

/**
 * Inventory order: the additions in their order groups, each group
 * contiguous by ordinal, then the replacements, which have no slot, by
 * ascending binary entry ID. `fromStart` requires every group to begin at
 * ordinal 0; a later page of the inventory may begin mid-group.
 */
export function addReleaseEntryOrderIssues(
  entries: readonly z.infer<typeof publicReleaseEntrySchema>[],
  fromStart: boolean,
  message: string,
  context: z.RefinementCtx,
): void {
  addDuplicateIssues(entries, ({ entryId }) => entryId, context, 'Release entry IDs must be unique');
  const nextOrdinal = new Map<WorkshopEntryOrderGroup, number>();
  let currentGroup = 0;
  let previousReplacementId: string | null = null;
  entries.forEach((entry, index) => {
    if (entry.operation === 'replace') {
      if (previousReplacementId !== null && compareBinaryText(previousReplacementId, entry.entryId) >= 0) {
        context.addIssue({ code: 'custom', path: [index, 'entryId'], message });
      }
      previousReplacementId = entry.entryId;
      return;
    }
    const group = workshopEntryOrderGroup(entry.kind);
    const groupIndex = WORKSHOP_ENTRY_ORDER_GROUPS.indexOf(group);
    const ordinal = nextOrdinal.get(group);
    if (
      previousReplacementId !== null
      || groupIndex < currentGroup
      || (ordinal === undefined ? fromStart && entry.ordinal !== 0 : entry.ordinal !== ordinal)
    ) {
      context.addIssue({ code: 'custom', path: [index, 'ordinal'], message });
    }
    currentGroup = groupIndex;
    nextOrdinal.set(group, entry.ordinal + 1);
  });
}

/** Release entries of the current entry-content version, in inventory order. */
const publicReleaseEntriesSchema = z.array(publicReleaseEntrySchema)
  .max(DYMOD_MAX_ARCHIVE_ENTRIES - 1)
  .superRefine((entries, context) => addReleaseEntryOrderIssues(
    entries, true, 'Release entries must use contiguous order-group order', context,
  ));

export const publicReleaseAssetSchemaV1 = z.object({
  assetId: assetIdSchema,
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  mimeType: normalizedPrivateImageMetadataSchemaV1.shape.mimeType,
  width: normalizedPrivateImageMetadataSchemaV1.shape.width,
  height: normalizedPrivateImageMetadataSchemaV1.shape.height,
  byteLength: normalizedPrivateImageMetadataSchemaV1.shape.byteLength,
  url: publicImageUrlSchemaV1,
}).superRefine(refineNormalizedImageBlobId);

const publicReleaseArtifactSchemaV1 = z.object({
  sha256: sha256Schema,
  byteLength: dymodArtifactByteLengthSchema,
  contentType: z.literal(DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
  downloadUrl: registryArtifactDownloadPathSchemaV1.nullable(),
});

/** Where a release's artifact downloads: a yanked release offers none. */
export function publicReleaseArtifactUrl(release: Readonly<{
  packageId: string;
  version: string;
  availability: RegistryReleaseAvailability;
}>): string | null {
  return release.availability === 'available'
    ? registryArtifactDownloadPathSchemaV1.parse(registryArtifactDownloadApiPath(release.packageId, release.version))
    : null;
}

function addArtifactUrlIssues(
  availability: RegistryReleaseAvailability,
  url: string | null,
  path: PropertyKey[],
  context: z.RefinementCtx,
): void {
  if ((availability === 'available') === (url !== null)) return;
  context.addIssue({
    code: 'custom',
    path,
    message: 'Artifact download availability must match the release status',
  });
}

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

const publicReleaseEntryCountSchema = z.number().int().nonnegative()
  .max(DYMOD_MAX_ARCHIVE_ENTRIES - 1).safe();

/** Content counts v3 count each entry kind of the release's entry-content version. */
function publicReleaseContentCountsSchemaAt(version: WorkshopEntryContentVersion) {
  const kinds = workshopEntryKindsAt(version);
  return z.object({
    ...workshopEntryKindShapeAt(version, publicReleaseEntryCountSchema),
    assets: z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
    openingPresets: z.number().int().nonnegative().safe(),
  }).superRefine((counts, context) => {
    const entryCount = kinds.reduce((total, kind) => total + counts[kind], 0);
    if (entryCount + counts.openingPresets < 1 || entryCount > DYMOD_MAX_ARCHIVE_ENTRIES - 1) {
      context.addIssue({
        code: 'custom',
        message: 'Public release entry counts must describe one legal archive',
      });
    }
  });
}

/** More card components than any shipped card listed. */
const MAX_PUBLIC_RELEASE_INELIGIBLE_COMPONENTS = 256;

/**
 * The card components a historical release declares a conflict with, by
 * ascending binary ID. Such a release cannot be installed on any card: it
 * stays listed with its signed relations and is never hidden or rewritten.
 */
export const publicReleaseIneligibleComponentIdsSchema = z.array(
  resolverNodeIdSchema.refine(isHistoricalCardComponentId, 'Only a card component can make a release ineligible'),
).max(MAX_PUBLIC_RELEASE_INELIGIBLE_COMPONENTS).superRefine((componentIds, context) => {
  componentIds.forEach((componentId, index) => {
    if (index === 0 || compareBinaryText(componentIds[index - 1], componentId) < 0) return;
    context.addIssue({
      code: 'custom',
      path: [index],
      message: 'Ineligible component IDs must be unique and ascending',
    });
  });
});

const publicReleaseRelationCountsSchema = z.object({
  dependencies: z.number().int().nonnegative().safe(),
  conflicts: z.number().int().nonnegative().safe(),
});

/**
 * The public detail shell is intentionally small. README, entry inventory, and
 * asset inventory use separately bounded projections below and never ride in
 * the initial detail/RSC payload.
 */
const publicReleaseOverviewSchema = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  /** The release's cover. A v4 response written before the field has none to state. */
  thumbnail: publicThumbnailSchemaV1.nullable().default(null),
  // The OG Worker can read a v4 overview from either Workshop deployment.
  // EC 5 added mvuScope to entry bodies, leaving the EC 4 counts unchanged.
  contentVersion: z.literal([4, CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION]),
  contentCounts: publicReleaseContentCountsSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  relationCounts: publicReleaseRelationCountsSchema,
  ineligibleComponentIds: publicReleaseIneligibleComponentIdsSchema,
  hasReadme: z.boolean(),
  artifact: publicReleaseArtifactSchemaV1,
  publishedAt: z.iso.datetime({ offset: true }),
}).superRefine((release, context) => {
  validatePackageType(release, context);
  addArtifactUrlIssues(release.availability, release.artifact.downloadUrl, ['artifact', 'downloadUrl'], context);
});

/** @alias An exact release detail shares the release overview shape. */
export const publicExactReleaseDetailSchema = publicReleaseOverviewSchema;

export const exactReleaseDetailResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryExactReleaseResponseSchemaVersion,
  dataSchema: publicExactReleaseDetailSchema,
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
      <= MAX_README_PREVIEW_BYTES
  ),
  'Public release README preview exceeds its UTF-8 byte limit',
);

export const publicReleaseReadmeSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  preview: boundedPublicReadmePreviewSchemaV1,
  previewTruncated: z.boolean(),
  rawUrl: registryReleaseReadmeRawPathSchemaV1,
  allowedImageUrls: z.array(publicImageUrlSchemaV1)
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

/** Release entries use the current entry-content version. */
export const publicReleaseEntriesProjectionSchema = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  entries: publicReleaseEntriesSchema,
});

export const releaseEntriesResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseEntriesResponseSchemaVersion,
  dataSchema: publicReleaseEntriesProjectionSchema,
});

export const publicReleaseAssetsProjectionSchemaV1 = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  assets: publicReleaseAssetsSchemaV1,
});

export const publicReleaseRelationItemSchemaV1 = z.object({
  targetId: resolverNodeIdSchema,
  range: semverRangeSchema,
});

/**
 * A signed relation as declared, beside the node resolution reads it as when
 * that differs: a historical card-component dependency names `daoyuan.core`
 * or the official character-pool DLC. Every other relation, and every
 * conflict, reads as declared (`null`).
 */
export const publicReleaseRelationProjectionItemSchema = publicReleaseRelationItemSchemaV1.extend({
  interpretedTargetId: resolverNodeIdSchema.nullable(),
}).superRefine((item, context) => {
  if (item.interpretedTargetId === item.targetId) {
    context.addIssue({
      code: 'custom',
      path: ['interpretedTargetId'],
      message: 'An interpreted target is listed only when it differs from the declared one',
    });
  }
});

const publicReleaseRelationPreviewItemsSchema = z.array(
  publicReleaseRelationProjectionItemSchema,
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

export const releaseRelationPreviewShape = {
  dependencies: publicReleaseRelationPreviewItemsSchema,
  conflicts: publicReleaseRelationPreviewItemsSchema,
  ineligibleComponentIds: publicReleaseIneligibleComponentIdsSchema,
};

export function addReleaseRelationPreviewIssues(
  projection: Readonly<{
    dependencies: readonly { targetId: string }[];
    conflicts: readonly { targetId: string; interpretedTargetId: string | null }[];
  }>,
  context: z.RefinementCtx,
) {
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
  projection.conflicts.forEach(({ targetId, interpretedTargetId }, index) => {
    if (interpretedTargetId !== null) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', index, 'interpretedTargetId'],
        message: 'A conflict reads as declared',
      });
    }
    if (!dependencyIds.has(targetId)) return;
    context.addIssue({
      code: 'custom',
      path: ['conflicts', index, 'targetId'],
      message: 'A release target cannot be both a dependency and a conflict',
    });
  });
}

// Preserve the field order of the public response alongside the shared checks.
export const publicReleaseRelationsProjectionSchema = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  availability: registryReleaseAvailabilitySchemaV1,
  ...releaseRelationPreviewShape,
  truncated: z.boolean(),
  completeArtifactUrl: registryArtifactDownloadPathSchemaV1.nullable(),
}).superRefine(addReleaseRelationPreviewIssues).superRefine((projection, context) => {
  addArtifactUrlIssues(projection.availability, projection.completeArtifactUrl, ['completeArtifactUrl'], context);
});

export const releaseRelationsResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryReleaseRelationsResponseSchemaVersion,
  dataSchema: publicReleaseRelationsProjectionSchema,
});

export const publicPackageDetailSchema = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  latestRelease: publicReleaseOverviewSchema.nullable(),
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

export const packageDetailResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopRegistryPackageDetailResponseSchemaVersion,
  dataSchema: publicPackageDetailSchema,
});

export const publicPublisherDetailSchemaV1 = z.object({
  ...publicPublisherSummarySchemaV1.shape,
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

  if (target.targetId === DAOYUAN_CORE_ID) {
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
    || target.knownCoreDependencyPath.at(-1)?.targetId !== DAOYUAN_CORE_ID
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

/**
 * The one card node a relation may name: `daoyuan.core`, at the exact card
 * versions the Registry publishes. Card components are not targets.
 */
const coreRegistryTargetSchema = z.object({
  kind: z.literal('core'),
  targetId: z.literal(DAOYUAN_CORE_ID),
  ...registryTargetVersionProjectionShapeV1,
  knownCoreDependencyPath: registryTargetCoreDependencyPathSchemaV1,
}).superRefine(validateRegistryTargetProjection);

const packageRegistryTargetSchema = z.object({
  kind: z.literal('package'),
  targetId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  latestRelease: z.union([
    publicReleaseSummarySchemaV1,
    publicReleaseSummarySchemaV1.pick({ version: true, displayName: true }).strict(),
  ]),
  publisher: publicPublisherSummarySchemaV1.nullable(),
  ...registryTargetVersionProjectionShapeV1,
  knownCoreDependencyPath: registryTargetCoreDependencyPathSchemaV1,
}).superRefine((target, context) => {
  validateRegistryTargetProjection(target, context);
  if (isBuiltinDlc(target.targetId) === ('publishedAt' in target.latestRelease)) {
    context.addIssue({ code: 'custom', path: ['latestRelease'], message: 'Unexpected publication metadata for target' });
  }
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

});

/** A relation target of the active model: the core or a package. */
export const registryTargetSchema = z.discriminatedUnion('kind', [
  coreRegistryTargetSchema,
  packageRegistryTargetSchema,
]);

export const registryTargetsResponseDataSchema = z.object({
  targets: z.array(registryTargetSchema)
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

/** Targets v2 offer the core and packages; v1 offered card components. */
export const registryTargetsResponseEnvelopeSchema = createEnvelopeSchema(
  WorkshopRegistryTargetsResponseSchemaVersion,
  registryTargetsResponseDataSchema,
);

export type PackageListQueryScopeV1 = z.infer<typeof packageListQueryScopeSchemaV1>;
export type PackageListQueryV1 = z.infer<typeof packageListQueryCodec.currentSchema>;
export type PublisherPackageListQueryV1 = z.infer<
  typeof publisherPackageListQueryCodec.currentSchema
>;
export type RegistryTargetsQueryV1 = z.infer<typeof registryTargetsQueryCodec.currentSchema>;
export type RegistryTargetsResponseData = z.infer<
  typeof registryTargetsResponseDataSchema
>;
export type PublicPublisherSummaryV1 = z.infer<typeof publicPublisherSummarySchemaV1>;
export type PublicPackageListItemV1 = z.infer<typeof publicPackageListItemSchemaV1>;
export type PackageListResponseDataV1 = z.infer<typeof packageListResponseDataSchemaV1>;
export type PublicThumbnailV1 = z.infer<typeof publicThumbnailSchemaV1>;
export type PublicReleaseHistoryV1 = z.infer<typeof publicReleaseHistorySchemaV1>;
export type PublicReleaseEntry = z.infer<typeof publicReleaseEntrySchema>;
export type PublicReleaseOverview = z.infer<typeof publicReleaseOverviewSchema>;
export type PublicExactReleaseDetail = z.infer<typeof publicExactReleaseDetailSchema>;
export type PublicReleaseReadmeV1 = z.infer<typeof publicReleaseReadmeSchemaV1>;
export type PublicReleaseReadmeSourceV1 = z.infer<
  typeof publicReleaseReadmeSourceSchemaV1
>;
export type PublicReleaseEntries = z.infer<
  typeof publicReleaseEntriesProjectionSchema
>;
export type PublicReleaseAssetsV1 = z.infer<
  typeof publicReleaseAssetsProjectionSchemaV1
>;
export type PublicReleaseRelations = z.infer<
  typeof publicReleaseRelationsProjectionSchema
>;
export type PublicPackageDetail = z.infer<typeof publicPackageDetailSchema>;
export type PublicPublisherDetailV1 = z.infer<typeof publicPublisherDetailSchemaV1>;
export type RegistryTarget = z.infer<typeof registryTargetSchema>;
