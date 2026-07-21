import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';
import {
  compareBinaryText,
  packageIdSchemaV1,
} from '@/modules/resolution/domain';

import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';
import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
  publicReleaseAssetSchemaV1,
  publicReleaseEntrySchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseRelationItemSchemaV1,
} from './contracts';
import type { ReleaseDocumentWireV1 } from './release-document';
import {
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
  registryReleaseReadmeRawApiPath,
} from './routes';
import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  registryContentBaseUrlSchema,
  registryReleaseAvailabilitySchemaV1,
} from './snapshot-common';
import type {
  RegistryAvailablePackageReleaseV1,
  RegistryAvailablePackageV1,
} from './snapshot-index';
import { assertReleaseDocumentMatchesIndexReleaseV1 } from './snapshot-verification';

import { createPublicReleaseReadmePreview } from './readme-preview';

export const MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS = 80;
export const MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS = 50;

const materializedReleaseRelationItemsSchemaV1 = z.array(
  publicReleaseRelationItemSchemaV1,
).max(MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS).superRefine((items, context) => {
  const targetIds = new Set<string>();
  items.forEach(({ targetId }, index) => {
    if (targetIds.has(targetId)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Materialized relation targets must be unique',
      });
    }
    targetIds.add(targetId);
    if (index > 0 && compareBinaryText(items[index - 1].targetId, targetId) >= 0) {
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Materialized relations must use ascending target ID order',
      });
    }
  });
});

const materializedReleaseRelationsCommonShapeV1 = {
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  dependencies: materializedReleaseRelationItemsSchemaV1,
  conflicts: materializedReleaseRelationItemsSchemaV1,
  truncated: z.boolean(),
} as const;

function addMaterializedReleaseRelationIssues(
  projection: Readonly<{
    dependencies: readonly Readonly<{ targetId: string }>[];
    conflicts: readonly Readonly<{ targetId: string }>[];
  }>,
  context: z.RefinementCtx,
): void {
  if (
    projection.dependencies.length + projection.conflicts.length
    > MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Materialized relation preview exceeds its item limit',
    });
  }
  const dependencyIds = new Set(
    projection.dependencies.map(({ targetId }) => targetId),
  );
  projection.conflicts.forEach(({ targetId }, index) => {
    if (!dependencyIds.has(targetId)) return;
    context.addIssue({
      code: 'custom',
      path: ['conflicts', index, 'targetId'],
      message: 'A materialized relation cannot be both required and conflicting',
    });
  });
}

const materializedAvailableReleaseRelationsSchemaV1 = z.strictObject({
  ...materializedReleaseRelationsCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  completeArtifactUrl: registryArtifactDownloadPathSchemaV1,
}).superRefine(addMaterializedReleaseRelationIssues);

const materializedYankedReleaseRelationsSchemaV1 = z.strictObject({
  ...materializedReleaseRelationsCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
}).superRefine(addMaterializedReleaseRelationIssues);

/** A yanked projection has no field capable of becoming an install link. */
export const materializedReleaseRelationsSchemaV1 = z.union([
  materializedAvailableReleaseRelationsSchemaV1,
  materializedYankedReleaseRelationsSchemaV1,
]);

function addReleaseEntryPreviewIssues(
  entries: readonly z.infer<typeof publicReleaseEntrySchemaV1>[],
  context: z.RefinementCtx,
): void {
  const entryIds = new Set<string>();
  const nextOrdinal = { worldbook: 0, regex: 0 };
  let currentGroup = 0;
  entries.forEach((entry, index) => {
    if (entryIds.has(entry.entryId)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'entryId'],
        message: 'Release entry preview IDs must be unique',
      });
    }
    entryIds.add(entry.entryId);
    const group = entry.kind === 'regex' ? 'regex' : 'worldbook';
    const groupIndex = group === 'worldbook' ? 0 : 1;
    if (groupIndex < currentGroup || entry.ordinal !== nextOrdinal[group]) {
      context.addIssue({
        code: 'custom',
        path: [index, 'ordinal'],
        message: 'Release entry preview order must remain contiguous',
      });
    }
    currentGroup = groupIndex;
    nextOrdinal[group] += 1;
  });
}

function addReleaseAssetPreviewIssues(
  assets: readonly z.infer<typeof publicReleaseAssetSchemaV1>[],
  context: z.RefinementCtx,
): void {
  assets.forEach((asset, index) => {
    if (
      index === 0
      || compareBinaryText(assets[index - 1].assetId, asset.assetId) < 0
    ) return;
    context.addIssue({
      code: 'custom',
      path: [index, 'assetId'],
      message: 'Release asset preview must use ascending asset ID order',
    });
  });
}

function addBoundedProjectionIssues(
  visibleCount: number,
  totalCount: number,
  truncated: boolean,
  context: z.RefinementCtx,
): void {
  if (visibleCount <= totalCount && truncated === (visibleCount < totalCount)) return;
  context.addIssue({
    code: 'custom',
    path: ['truncated'],
    message: 'Release preview bounds must match its total count',
  });
}

export const materializedReleaseEntriesSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  entries: z.array(publicReleaseEntrySchemaV1)
    .max(MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS)
    .superRefine(addReleaseEntryPreviewIssues),
  totalCount: z.number().int().positive().max(REGISTRY_PREVIEW_MAX_ENTRIES).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  addBoundedProjectionIssues(
    projection.entries.length,
    projection.totalCount,
    projection.truncated,
    context,
  );
});

export const materializedReleaseAssetsSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  assets: z.array(publicReleaseAssetSchemaV1)
    .max(MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS)
    .superRefine(addReleaseAssetPreviewIssues),
  totalCount: z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  addBoundedProjectionIssues(
    projection.assets.length,
    projection.totalCount,
    projection.truncated,
    context,
  );
});

export const materializedReleaseDocumentProjectionSchemaV1 = z.strictObject({
  readme: publicReleaseReadmeSchemaV1,
  entries: materializedReleaseEntriesSchemaV1,
  assets: materializedReleaseAssetsSchemaV1,
  relations: materializedReleaseRelationsSchemaV1,
}).superRefine((projection, context) => {
  const identity = projection.readme;
  for (const [field, candidate] of Object.entries({
    entries: projection.entries,
    assets: projection.assets,
    relations: projection.relations,
  })) {
    if (
      candidate.packageId === identity.packageId
      && candidate.version === identity.version
    ) continue;
    context.addIssue({
      code: 'custom',
      path: [field],
      message: 'ReleaseDocument projections must share one exact release identity',
    });
  }
});

export const ConsumerReleaseContentSchemaVersion = 1 as const;

const consumerReleaseReadmeSchemaV1 = z.object({
  preview: publicReleaseReadmeSchemaV1.shape.preview,
  totalByteLength: z.number().int().nonnegative().safe(),
  truncated: z.boolean(),
  allowedImageUrls: publicReleaseReadmeSchemaV1.shape.allowedImageUrls,
}).superRefine((readme, context) => {
  if (
    readme.preview === null
    && (readme.totalByteLength !== 0 || readme.truncated)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['preview'],
      message: 'A missing README cannot describe truncated source bytes',
    });
  }
  if (
    readme.preview !== null
    && createPublicReleaseReadmePreview(readme.preview).previewTruncated
  ) {
    context.addIssue({
      code: 'custom',
      path: ['preview'],
      message: 'README preview exceeds its parsed AST node limit',
    });
  }
  const previewByteLength = readme.preview === null
    ? 0
    : new TextEncoder().encode(readme.preview).byteLength;
  if (
    previewByteLength <= readme.totalByteLength
    && readme.truncated === (previewByteLength < readme.totalByteLength)
  ) return;
  context.addIssue({
    code: 'custom',
    path: ['truncated'],
    message: 'README preview bounds must match its source byte length',
  });
});

const consumerReleaseEntriesSchemaV1 = z.object({
  items: z.array(publicReleaseEntrySchemaV1)
    .max(MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS)
    .superRefine(addReleaseEntryPreviewIssues),
  totalCount: z.number().int().positive().max(REGISTRY_PREVIEW_MAX_ENTRIES).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  addBoundedProjectionIssues(
    projection.items.length,
    projection.totalCount,
    projection.truncated,
    context,
  );
});

const consumerReleaseAssetsSchemaV1 = z.object({
  items: z.array(publicReleaseAssetSchemaV1)
    .max(MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS)
    .superRefine(addReleaseAssetPreviewIssues),
  totalCount: z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  addBoundedProjectionIssues(
    projection.items.length,
    projection.totalCount,
    projection.truncated,
    context,
  );
});

export const consumerReleaseContentSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1,
  readme: consumerReleaseReadmeSchemaV1,
  entries: consumerReleaseEntriesSchemaV1,
  assets: consumerReleaseAssetsSchemaV1,
  relations: boundedReleaseRelationsSchemaV1,
});

export const consumerReleaseContentEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseContentSchemaV1,
);

export const consumerReleaseContentCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseContentSchemaV1,
  persistedSchema: consumerReleaseContentEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type MaterializedReleaseRelationsV1 = z.infer<
  typeof materializedReleaseRelationsSchemaV1
>;
export type MaterializedReleaseEntriesV1 = z.infer<
  typeof materializedReleaseEntriesSchemaV1
>;
export type MaterializedReleaseAssetsV1 = z.infer<
  typeof materializedReleaseAssetsSchemaV1
>;
export type MaterializedReleaseDocumentProjectionV1 = z.infer<
  typeof materializedReleaseDocumentProjectionSchemaV1
>;
export type ConsumerReleaseContentV1 = z.infer<
  typeof consumerReleaseContentSchemaV1
>;

export class ReleaseDocumentPresentationError extends Error {
  constructor() {
    super('ReleaseDocument cannot be projected safely');
    this.name = 'ReleaseDocumentPresentationError';
  }
}

function resolveImmutableContentUrl(contentBaseUrl: string, pathname: string): string {
  const canonicalBaseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const resolved = new URL(pathname, canonicalBaseUrl).toString();
  if (resolved !== `${canonicalBaseUrl}${pathname}`) {
    throw new ReleaseDocumentPresentationError();
  }
  return resolved;
}

function projectReleaseEntries(
  packageId: string,
  version: string,
  document: ReleaseDocumentWireV1,
) {
  const entry = (entryId: string) => {
    const selected = document.entries[entryId];
    if (!selected) throw new ReleaseDocumentPresentationError();
    return selected;
  };
  const worldbookEntries = document.ordering.worldbookOrder.map((entryId, ordinal) => {
    const selected = entry(entryId);
    return {
      entryId,
      kind: selected.type,
      ordinal,
      defaultEnabled: selected.defaultEnabled,
    };
  });
  const regexEntries = document.ordering.regexOrder.map((entryId, ordinal) => {
    const selected = entry(entryId);
    return {
      entryId,
      kind: selected.type,
      ordinal,
      defaultEnabled: selected.defaultEnabled,
    };
  });
  const entries = [...worldbookEntries, ...regexEntries];
  const preview = entries.slice(0, MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS);
  return materializedReleaseEntriesSchemaV1.parse({
    packageId,
    version,
    entries: preview,
    totalCount: entries.length,
    truncated: preview.length < entries.length,
  });
}

function projectReleaseAssets(
  packageId: string,
  version: string,
  contentBaseUrl: string,
  document: ReleaseDocumentWireV1,
) {
  const assets = Object.entries(document.assets)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([assetId, asset]) => ({
      assetId,
      label: asset.label,
      path: asset.path,
      blobId: asset.blobId,
      sha256: asset.sha256,
      mimeType: asset.mediaType,
      width: asset.width,
      height: asset.height,
      byteLength: asset.byteLength,
      url: resolveImmutableContentUrl(contentBaseUrl, asset.pathname),
    }));
  const preview = assets.slice(0, MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS);
  return materializedReleaseAssetsSchemaV1.parse({
    packageId,
    version,
    assets: preview,
    totalCount: assets.length,
    truncated: preview.length < assets.length,
  });
}

function releaseRelationCandidates(
  document: ReleaseDocumentWireV1,
): ReadonlyArray<Readonly<{
  kind: 'dependency' | 'conflict';
  targetId: string;
  range: string;
}>> {
  return [
    ...Object.entries(document.dependencies).map(([targetId, range]) => ({
      kind: 'dependency' as const,
      targetId,
      range,
    })),
    ...Object.entries(document.conflicts).map(([targetId, range]) => ({
      kind: 'conflict' as const,
      targetId,
      range,
    })),
  ].sort((left, right) => {
    const byTargetId = compareBinaryText(left.targetId, right.targetId);
    if (byTargetId !== 0) return byTargetId;
    return left.kind === 'dependency' ? -1 : 1;
  });
}

function projectReleaseRelations(
  packageId: string,
  version: string,
  availability: RegistryAvailablePackageReleaseV1['availability'],
  document: ReleaseDocumentWireV1,
): MaterializedReleaseRelationsV1 {
  const candidates = releaseRelationCandidates(document);
  const preview = candidates.slice(0, MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS);
  const common = {
    packageId,
    version,
    availability,
    dependencies: preview
      .filter(({ kind }) => kind === 'dependency')
      .map(({ targetId, range }) => ({ targetId, range })),
    conflicts: preview
      .filter(({ kind }) => kind === 'conflict')
      .map(({ targetId, range }) => ({ targetId, range })),
    truncated: candidates.length > preview.length,
  } as const;
  return materializedReleaseRelationsSchemaV1.parse(
    availability === registryReleaseAvailabilitySchemaV1.enum.available
      ? {
          ...common,
          completeArtifactUrl: registryArtifactDownloadApiPath(packageId, version),
        }
      : common,
  );
}

export function projectMaterializedReleaseDocument(
  contentBaseUrl: string,
  workshopPackageInput: RegistryAvailablePackageV1,
  releaseVersion: string,
  documentInput: ReleaseDocumentWireV1,
): MaterializedReleaseDocumentProjectionV1 {
  const verified = assertReleaseDocumentMatchesIndexReleaseV1(
    workshopPackageInput,
    releaseVersion,
    documentInput,
  );
  const workshopPackage = verified.package;
  const release = verified.release;
  const document = verified.document;
  const packageId = workshopPackage.packageId;
  const version = release.version;
  const assets = projectReleaseAssets(
    packageId,
    version,
    contentBaseUrl,
    document,
  );
  return materializedReleaseDocumentProjectionSchemaV1.parse({
    readme: {
      packageId,
      version,
      ...createPublicReleaseReadmePreview(document.readme),
      rawUrl: registryReleaseReadmeRawApiPath(packageId, version),
      allowedImageUrls: Object.entries(document.assets)
        .sort(([left], [right]) => compareBinaryText(left, right))
        .map(([, { pathname }]) => resolveImmutableContentUrl(
          contentBaseUrl,
          pathname,
        )),
    },
    entries: projectReleaseEntries(packageId, version, document),
    assets,
    relations: projectReleaseRelations(
      packageId,
      version,
      release.availability,
      document,
    ),
  });
}

/**
 * Produces the bounded client view from one already verified Index/RD pair.
 * Locators, provider metadata, signing metadata, and install URLs stay inside
 * the Registry session and cannot cross this presentation boundary.
 */
export function projectConsumerReleaseContent(
  contentBaseUrl: string,
  workshopPackageInput: RegistryAvailablePackageV1,
  releaseVersion: string,
  documentInput: ReleaseDocumentWireV1,
): ConsumerReleaseContentV1 {
  const verified = assertReleaseDocumentMatchesIndexReleaseV1(
    workshopPackageInput,
    releaseVersion,
    documentInput,
  );
  const packageId = verified.package.packageId;
  const version = verified.release.version;
  const document = verified.document;
  const entryProjection = projectReleaseEntries(packageId, version, document);
  const assetProjection = projectReleaseAssets(
    packageId,
    version,
    contentBaseUrl,
    document,
  );
  const readmePreview = createPublicReleaseReadmePreview(document.readme);
  const allowedImageUrls = Object.entries(document.assets)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([, { pathname }]) => resolveImmutableContentUrl(contentBaseUrl, pathname));

  return consumerReleaseContentSchemaV1.parse({
    packageId,
    version,
    availability: verified.release.availability,
    readme: {
      preview: readmePreview.preview,
      totalByteLength: document.readme === null
        ? 0
        : new TextEncoder().encode(document.readme).byteLength,
      truncated: readmePreview.previewTruncated,
      allowedImageUrls,
    },
    entries: {
      items: entryProjection.entries,
      totalCount: entryProjection.totalCount,
      truncated: entryProjection.truncated,
    },
    assets: {
      items: assetProjection.assets,
      totalCount: assetProjection.totalCount,
      truncated: assetProjection.truncated,
    },
    relations: projectBoundedReleaseRelations(
      document.dependencies,
      document.conflicts,
    ),
  });
}
