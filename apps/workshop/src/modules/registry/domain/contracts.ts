import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import semver from 'semver';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  dlcPackageSchemaV1,
  dymodKeyIdSchema,
  entryIdSchema,
  labelSchema,
  modPackageSchemaV1,
  normalizedTextSchema,
  packageVersionSchema,
  publisherIdSchema,
  semverRangeSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
  DYMOD_MAX_ARCHIVE_ENTRIES,
} from '@/modules/dymod/domain';
import {
  cardComponentIdSchemaV1,
  packageIdSchemaV1,
  packageTypeSchemaV1,
  resolutionNodeIdSchemaV1,
} from '@/modules/resolution/domain';

export const WorkshopRegistryProtocolSchemaVersion = 1 as const;
export const MAX_PACKAGE_LIST_PAGE_SIZE = 100;
export const DEFAULT_PACKAGE_LIST_PAGE_SIZE = 30;
export const MAX_REGISTRY_SEARCH_QUERY_CHARS = 256;
export const MAX_REGISTRY_CURSOR_CHARS = 1_024;

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;
const REGISTRY_SEARCH_WHITESPACE_PATTERN = /\s+/gu;
const SAME_ORIGIN_BASE = 'https://workshop.invalid';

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

export const publicPublisherSummarySchemaV1 = z.object({
  publisherId: publisherIdSchema,
  currentDisplayName: labelSchema,
  currentAvatarUrl: z.url().startsWith('https://').nullable(),
});

export const publicReleaseSummarySchemaV1 = z.object({
  version: packageVersionSchema,
  displayName: labelSchema,
  summary: labelSchema,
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

export const packageListResponseDataSchemaV1 = z.object({
  items: z.array(publicPackageListItemSchemaV1)
    .max(MAX_PACKAGE_LIST_PAGE_SIZE)
    .superRefine((items, context) => {
      addDuplicateIssues(
        items,
        ({ packageId }) => packageId,
        context,
        'Package list items must have unique package IDs',
      );
      items.forEach((item, index) => {
        if (index === 0) return;
        const previous = items[index - 1];
        const previousTime = Date.parse(previous.latestRelease.publishedAt);
        const currentTime = Date.parse(item.latestRelease.publishedAt);
        if (
          previousTime > currentTime
          || (previousTime === currentTime && previous.packageId < item.packageId)
        ) return;
        context.addIssue({
          code: 'custom',
          path: [index],
          message: 'Package list must use latestPublishedAt DESC, packageId ASC order',
        });
      });
    }),
  nextCursor: opaqueRegistryCursorSchemaV1.nullable(),
});

export const packageListResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  packageListResponseDataSchemaV1,
);

export const packageListResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: packageListResponseDataSchemaV1,
  persistedSchema: packageListResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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

export const releaseHistoryResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicReleaseHistorySchemaV1,
  persistedSchema: releaseHistoryResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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
  label: labelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive().safe(),
  height: z.number().int().positive().safe(),
  byteLength: z.number().int().positive().safe(),
  url: z.url().startsWith('https://'),
}).superRefine((asset, context) => {
  if (asset.blobId !== `sha256:${asset.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'Public asset blob ID must match its SHA-256',
    });
  }
});

export const sameOriginWorkshopApiUrlSchemaV1 = z.string()
  .min(1)
  .max(2_048)
  .superRefine((value, context) => {
    try {
      const parsed = new URL(value, SAME_ORIGIN_BASE);
      if (
        !value.startsWith('/workshop/api/')
        || parsed.origin !== SAME_ORIGIN_BASE
        || parsed.hash.length > 0
        || `${parsed.pathname}${parsed.search}` !== value
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Download URL must be a canonical same-origin Workshop API URL',
        });
      }
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Download URL must be a canonical same-origin Workshop API URL',
      });
    }
  });

export const artifactDownloadMetadataSchemaV1 = z.object({
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
  contentType: z.literal('application/octet-stream'),
  downloadUrl: sameOriginWorkshopApiUrlSchemaV1,
});

export const publicExactReleaseDetailSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: packageVersionSchema,
  displayName: labelSchema,
  summary: labelSchema,
  readme: normalizedTextSchema.nullable(),
  dependencies: publicReleaseRelationMapSchemaV1.refine(
    (relations) => Object.keys(relations).length > 0,
    'A public release must declare at least one dependency',
  ),
  conflicts: publicReleaseRelationMapSchemaV1,
  entries: publicReleaseEntriesSchemaV1,
  assets: z.array(publicReleaseAssetSchemaV1).superRefine((assets, context) => {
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
  }),
  artifact: artifactDownloadMetadataSchemaV1,
  signingKeyId: dymodKeyIdSchema,
  publishedAt: z.iso.datetime({ offset: true }),
}).superRefine((release, context) => {
  validatePackageType(release, context);
  for (const targetId of Object.keys(release.dependencies)) {
    if (Object.hasOwn(release.conflicts, targetId)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', targetId],
        message: 'A release target cannot be both a dependency and a conflict',
      });
    }
  }
});

export const exactReleaseDetailResponseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopRegistryProtocolSchemaVersion,
  publicExactReleaseDetailSchemaV1,
);

export const exactReleaseDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicExactReleaseDetailSchemaV1,
  persistedSchema: exactReleaseDetailResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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

export const packageDetailResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopRegistryProtocolSchemaVersion,
  dataSchema: publicPackageDetailSchemaV1,
  persistedSchema: packageDetailResponseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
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
  .superRefine((versions, context) => {
    addDuplicateIssues(
      versions,
      (version) => version,
      context,
      'Registry target versions must be unique',
    );
    addDescendingVersionIssues(versions, (version) => version, context);
  });

const cardComponentRegistryTargetSchemaV1 = z.object({
  kind: z.literal('component'),
  targetId: cardComponentIdSchemaV1,
  displayName: labelSchema,
  availableVersions: availableVersionsSchemaV1,
});

const packageRegistryTargetSchemaV1 = z.object({
  kind: z.literal('package'),
  targetId: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  latestRelease: publicReleaseSummarySchemaV1,
  publisher: publicPublisherSummarySchemaV1.nullable(),
  availableVersions: availableVersionsSchemaV1,
}).superRefine((target, context) => {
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
  targets: z.array(registryTargetSchemaV1).superRefine((targets, context) => {
    addDuplicateIssues(
      targets,
      ({ kind, targetId }) => `${kind}:${targetId}`,
      context,
      'Registry target identities must be unique',
    );
  }),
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
export type PublicPublisherSummaryV1 = z.infer<typeof publicPublisherSummarySchemaV1>;
export type PublicReleaseSummaryV1 = z.infer<typeof publicReleaseSummarySchemaV1>;
export type PublicPackageListItemV1 = z.infer<typeof publicPackageListItemSchemaV1>;
export type PackageListResponseDataV1 = z.infer<typeof packageListResponseDataSchemaV1>;
export type PublicReleaseHistoryV1 = z.infer<typeof publicReleaseHistorySchemaV1>;
export type PublicReleaseEntryV1 = z.infer<typeof publicReleaseEntrySchemaV1>;
export type PublicReleaseAssetV1 = z.infer<typeof publicReleaseAssetSchemaV1>;
export type ArtifactDownloadMetadataV1 = z.infer<typeof artifactDownloadMetadataSchemaV1>;
export type PublicExactReleaseDetailV1 = z.infer<typeof publicExactReleaseDetailSchemaV1>;
export type PublicPackageDetailV1 = z.infer<typeof publicPackageDetailSchemaV1>;
export type PublicPublisherDetailV1 = z.infer<typeof publicPublisherDetailSchemaV1>;
export type RegistryTargetV1 = z.infer<typeof registryTargetSchemaV1>;
export type ArtifactDownloadResponseDataV1 = z.infer<
  typeof artifactDownloadResponseDataSchemaV1
>;
