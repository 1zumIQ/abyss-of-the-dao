import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/catalog/opening/contracts';
import {
  workshopModalAssetCodecV4,
} from '@daoyuan/catalog/modal/asset';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  draftStylePathSchemaV1,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageVersionSchema,
} from '@/modules/content/domain';
import {
  compareBinaryText,
  packageIdSchemaV1,
} from '@/modules/resolution/domain';
import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';
import { projectWorkshopModalAsset } from './modal-entry-presentation';
import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
  publicReleaseAssetSchemaV1,
  publicReleaseEntrySchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseRelationItemSchemaV1,
} from './contracts';
import {
  releaseDocumentAssetEntries,
  type ReleaseDocument as ReleaseDocumentWire,
} from './release-document';
import {
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
  registryReleaseReadmeRawApiPath,
} from './routes';
import {
  RELEASE_DOCUMENT_MAX_ENTRIES,
  registryContentBaseUrlSchema,
  registryReleaseAvailabilitySchemaV1,
} from './snapshot-common';
import type {
  RegistryAvailablePackageReleaseV1,
  RegistryAvailablePackageV3,
  RegistryAvailablePackageV1,
} from './snapshot-index';
import { assertReleaseDocumentMatchesIndexReleaseV1 } from './snapshot-verification';

import { createPublicReleaseReadmePreview } from './readme-preview';

export const MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS = 80;
export const MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS = 50;
export const CONSUMER_RELEASE_ENTRY_PAGE_ITEMS = 80;
export const CONSUMER_RELEASE_ASSET_PAGE_ITEMS = 50;
export const CONSUMER_RELEASE_STYLE_PAGE_ITEMS = 80;
export const CONSUMER_RELEASE_TEXT_PAGE_BYTES = 64 * 1024;

/** Search only entry labels and trigger keywords, never injected bodies or assets. */
export function releaseDocumentMatchesEntryQuery(document: ReleaseDocumentWire, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  const matches = (value: string) => value.toLowerCase().includes(needle);
  for (const entry of Object.values(document.entries)) {
    if (entry.type === 'regex') {
      if (matches(entry.content.scriptName)) return true;
    } else {
      const { displayName, worldbook } = entry.content;
      if ([displayName, worldbook.comment, ...worldbook.keys, ...worldbook.secondary_keys].some(matches)) return true;
    }
  }
  return 'openingPresets' in document
    && Object.values(document.openingPresets).some((preset) => matches(preset.displayName));
}

const utf8Encoder = new TextEncoder();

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
  assets: readonly Readonly<{ assetId: string }>[],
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
  totalCount: z.number().int().positive().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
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

/**
 * 消费投影的条目项:公开条目字段之外附带从已验签内容提取的展示名
 * (worldbook/character 的 displayName、regex 的 scriptName),供条目清单
 * 直接呈现有意义的标题。发布 Index 与 SSR materialized 投影不受影响。
 */
export const consumerReleaseEntryItemSchemaV1 = publicReleaseEntrySchemaV1.extend({
  label: labelSchema.max(256),
});

function releaseEntryLabel(entry: ReleaseDocumentWire['entries'][string]): string {
  return entry.type === 'regex' ? entry.content.scriptName : entry.content.displayName;
}

/** 为消费投影的条目页附加展示名;条目必然存在于已验签文档中。 */
function withEntryLabels(
  document: ReleaseDocumentWire,
  items: readonly z.infer<typeof publicReleaseEntrySchemaV1>[],
): z.infer<typeof consumerReleaseEntryItemSchemaV1>[] {
  return items.map((item) => {
    const entry = document.entries[item.entryId];
    if (!entry) throw new ReleaseDocumentPresentationError();
    return { ...item, label: releaseEntryLabel(entry) };
  });
}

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
    : utf8Encoder.encode(readme.preview).byteLength;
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
  items: z.array(consumerReleaseEntryItemSchemaV1)
    .max(MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS)
    .superRefine(addReleaseEntryPreviewIssues),
  totalCount: z.number().int().positive().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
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
  items: z.array(z.object({
    assetId: publicReleaseAssetSchemaV1.shape.assetId,
    label: publicReleaseAssetSchemaV1.shape.label,
    path: publicReleaseAssetSchemaV1.shape.path,
    blobId: publicReleaseAssetSchemaV1.shape.blobId,
    sha256: publicReleaseAssetSchemaV1.shape.sha256,
    mimeType: publicReleaseAssetSchemaV1.shape.mimeType,
    width: publicReleaseAssetSchemaV1.shape.width,
    height: publicReleaseAssetSchemaV1.shape.height,
    byteLength: publicReleaseAssetSchemaV1.shape.byteLength,
    url: publicReleaseAssetSchemaV1.shape.url,
  }).superRefine((asset, context) => {
    if (asset.blobId !== `sha256:${asset.sha256}`) {
      context.addIssue({
        code: 'custom',
        path: ['blobId'],
        message: 'Consumer asset Blob ID must match its SHA-256',
      });
    }
  }))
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

const consumerReleaseStyleItemSchemaV1 = z.object({
  path: draftStylePathSchemaV1,
  ordinal: z.number().int().nonnegative().safe(),
  byteLength: z.number().int().nonnegative().safe(),
});

function addReleaseStylePageIssues(
  styles: readonly z.infer<typeof consumerReleaseStyleItemSchemaV1>[],
  context: z.RefinementCtx,
): void {
  const paths = new Set<string>();
  styles.forEach((style, index) => {
    if (paths.has(style.path)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'path'],
        message: 'Consumer release style paths must be unique',
      });
    }
    paths.add(style.path);
    if (
      index > 0
      && style.ordinal !== styles[index - 1].ordinal + 1
    ) {
      context.addIssue({
        code: 'custom',
        path: [index, 'ordinal'],
        message: 'Consumer release styles must preserve styleOrder',
      });
    }
  });
}

function addReleaseStyleStartOrdinalIssue(
  styles: readonly z.infer<typeof consumerReleaseStyleItemSchemaV1>[],
  expectedOrdinal: number,
  context: z.RefinementCtx,
): void {
  if (styles.length === 0 || styles[0].ordinal === expectedOrdinal) return;
  context.addIssue({
    code: 'custom',
    path: ['items', 0, 'ordinal'],
    message: 'Consumer release styles must start at the requested styleOrder offset',
  });
}

const consumerReleaseStylesSchemaV1 = z.object({
  items: z.array(consumerReleaseStyleItemSchemaV1)
    .max(CONSUMER_RELEASE_STYLE_PAGE_ITEMS)
    .superRefine(addReleaseStylePageIssues),
  totalCount: z.number().int().nonnegative()
    .max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  addReleaseStyleStartOrdinalIssue(projection.items, 0, context);
  addBoundedProjectionIssues(
    projection.items.length,
    projection.totalCount,
    projection.truncated,
    context,
  );
});

const emptyConsumerReleaseStyles = () => ({
  items: [],
  totalCount: 0,
  truncated: false,
});

const consumerOpeningPresetSummarySchema = z.object({
  entryId: entryIdSchema,
  displayName: labelSchema.max(256),
  scope: z.enum(['complete', 'partial']),
});

export const consumerReleaseContentSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1,
  readme: consumerReleaseReadmeSchemaV1,
  entries: consumerReleaseEntriesSchemaV1,
  assets: consumerReleaseAssetsSchemaV1,
  styles: consumerReleaseStylesSchemaV1.default(emptyConsumerReleaseStyles),
  openingPresets: z.array(consumerOpeningPresetSummarySchema).max(OPENING_PRESETS_PER_PACKAGE).optional(),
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

const consumerPageOffsetSchemaV1 = z.number().int().nonnegative().safe();
export const consumerReleaseEntryIdSchemaV1 = entryIdSchema;
export const consumerReleaseStylePathSchemaV1 = draftStylePathSchemaV1;
const consumerTextPageSchemaV1 = z.object({
  offset: consumerPageOffsetSchemaV1,
  source: normalizedTextSchema,
  totalLength: z.number().int().nonnegative().safe(),
  totalByteLength: z.number().int().nonnegative().safe(),
  nextOffset: consumerPageOffsetSchemaV1.nullable(),
}).superRefine((page, context) => {
  const byteLength = utf8Encoder.encode(page.source).byteLength;
  if (byteLength > CONSUMER_RELEASE_TEXT_PAGE_BYTES) {
    context.addIssue({
      code: 'custom',
      path: ['source'],
      message: 'Consumer release text page exceeds its byte limit',
    });
  }
  if (byteLength > page.totalByteLength) {
    context.addIssue({
      code: 'custom',
      path: ['totalByteLength'],
      message: 'Consumer release text byte length is inconsistent',
    });
  }
  const expectedNext = page.offset + page.source.length < page.totalLength
    ? page.offset + page.source.length
    : null;
  if (
    page.offset > page.totalLength
    || page.offset + page.source.length > page.totalLength
    || (page.offset < page.totalLength && page.source.length === 0)
    || page.nextOffset !== expectedNext
  ) {
    context.addIssue({
      code: 'custom',
      path: ['nextOffset'],
      message: 'Consumer release text cursor must match its source bounds',
    });
  }
});

function addConsumerEntryPageIssues(
  items: readonly z.infer<typeof publicReleaseEntrySchemaV1>[],
  context: z.RefinementCtx,
): void {
  const entryIds = new Set<string>();
  let currentGroup = 0;
  let previousOrdinal: number | null = null;
  for (const [index, item] of items.entries()) {
    if (entryIds.has(item.entryId)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'entryId'],
        message: 'Consumer release entry page IDs must be unique',
      });
    }
    entryIds.add(item.entryId);
    const group = item.kind === 'regex' ? 1 : 0;
    if (
      group < currentGroup
      || (group === currentGroup
        && previousOrdinal !== null
        && item.ordinal !== previousOrdinal + 1)
    ) {
      context.addIssue({
        code: 'custom',
        path: [index, 'ordinal'],
        message: 'Consumer release entry page must preserve release order',
      });
    }
    if (group !== currentGroup) previousOrdinal = null;
    currentGroup = group;
    previousOrdinal = item.ordinal;
  }
}

function addConsumerPageBoundsIssues(
  input: Readonly<{
    offset: number;
    visibleCount: number;
    totalCount: number;
    nextOffset: number | null;
    pageLimit: number;
  }>,
  context: z.RefinementCtx,
): void {
  const expectedVisible = Math.min(
    input.pageLimit,
    Math.max(0, input.totalCount - input.offset),
  );
  const expectedNext = input.offset + expectedVisible < input.totalCount
    ? input.offset + expectedVisible
    : null;
  if (
    input.offset > input.totalCount
    || input.visibleCount !== expectedVisible
    || input.nextOffset !== expectedNext
  ) {
    context.addIssue({
      code: 'custom',
      path: ['nextOffset'],
      message: 'Consumer release page bounds are inconsistent',
    });
  }
}

export const consumerReleaseEntryPageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  offset: consumerPageOffsetSchemaV1,
  items: z.array(consumerReleaseEntryItemSchemaV1)
    .max(CONSUMER_RELEASE_ENTRY_PAGE_ITEMS)
    .superRefine(addConsumerEntryPageIssues),
  totalCount: z.number().int().positive().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
  nextOffset: consumerPageOffsetSchemaV1.nullable(),
}).superRefine((page, context) => addConsumerPageBoundsIssues({
  offset: page.offset,
  visibleCount: page.items.length,
  totalCount: page.totalCount,
  nextOffset: page.nextOffset,
  pageLimit: CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
}, context));

export const consumerReleaseAssetPageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  offset: consumerPageOffsetSchemaV1,
  items: consumerReleaseAssetsSchemaV1.shape.items
    .max(CONSUMER_RELEASE_ASSET_PAGE_ITEMS)
    .superRefine(addReleaseAssetPreviewIssues),
  totalCount: z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
  nextOffset: consumerPageOffsetSchemaV1.nullable(),
}).superRefine((page, context) => addConsumerPageBoundsIssues({
  offset: page.offset,
  visibleCount: page.items.length,
  totalCount: page.totalCount,
  nextOffset: page.nextOffset,
  pageLimit: CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
}, context));

export const consumerReleaseStylePageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  offset: consumerPageOffsetSchemaV1,
  items: z.array(consumerReleaseStyleItemSchemaV1)
    .max(CONSUMER_RELEASE_STYLE_PAGE_ITEMS)
    .superRefine(addReleaseStylePageIssues),
  totalCount: z.number().int().nonnegative()
    .max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
  nextOffset: consumerPageOffsetSchemaV1.nullable(),
}).superRefine((page, context) => addConsumerPageBoundsIssues({
  offset: page.offset,
  visibleCount: page.items.length,
  totalCount: page.totalCount,
  nextOffset: page.nextOffset,
  pageLimit: CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
}, context)).superRefine((page, context) => {
  addReleaseStyleStartOrdinalIssue(page.items, page.offset, context);
});

export const consumerReleaseReadmePageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  page: consumerTextPageSchemaV1.nullable(),
});

const consumerReleaseEntryDetailCommonShapeV1 = {
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  entryId: consumerReleaseEntryIdSchemaV1,
} as const;

const consumerReleaseEntryModalPageSchemaV1 = z.object({
  ...consumerReleaseEntryDetailCommonShapeV1,
  presentation: z.literal('modal'),
  allowedImageUrls: publicReleaseReadmeSchemaV1.shape.allowedImageUrls,
  asset: workshopModalAssetCodecV4.currentSchema,
}).superRefine((detail, context) => {
  const asset = detail.asset.data;
  for (const [field, expected, actual] of [
    ['packageId', detail.packageId, asset.packageId],
    ['version', detail.version, asset.version],
    ['entryId', detail.entryId, asset.entryId],
  ] as const) {
    if (expected === actual) continue;
    context.addIssue({
      code: 'custom',
      path: ['asset', 'data', field],
      message: 'Modal asset identity must match its consumer projection',
    });
  }
});

const consumerReleaseEntrySourcePageSchemaV1 = z.object({
  ...consumerReleaseEntryDetailCommonShapeV1,
  presentation: z.literal('source'),
  kind: publicReleaseEntrySchemaV1.shape.kind,
  page: consumerTextPageSchemaV1,
});

export const consumerReleaseEntryDetailPageSchemaV1 = z.discriminatedUnion(
  'presentation',
  [
    consumerReleaseEntryModalPageSchemaV1,
    consumerReleaseEntrySourcePageSchemaV1,
    z.object({
      ...consumerReleaseEntryDetailCommonShapeV1,
      presentation: z.literal('opening-preset'),
      preset: openingPresetContentSchema,
    }),
  ],
);

export const consumerReleaseStyleDetailPageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  path: consumerReleaseStylePathSchemaV1,
  page: consumerTextPageSchemaV1,
});

export const consumerReleaseEntryPageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseEntryPageSchemaV1,
);
export const consumerReleaseAssetPageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseAssetPageSchemaV1,
);
export const consumerReleaseStylePageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseStylePageSchemaV1,
);
export const consumerReleaseReadmePageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseReadmePageSchemaV1,
);
export const consumerReleaseEntryDetailPageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseEntryDetailPageSchemaV1,
);
export const consumerReleaseStyleDetailPageEnvelopeSchemaV1 = createEnvelopeSchema(
  ConsumerReleaseContentSchemaVersion,
  consumerReleaseStyleDetailPageSchemaV1,
);

export const consumerReleaseEntryPageCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseEntryPageSchemaV1,
  persistedSchema: consumerReleaseEntryPageEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
export const consumerReleaseAssetPageCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseAssetPageSchemaV1,
  persistedSchema: consumerReleaseAssetPageEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
export const consumerReleaseStylePageCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseStylePageSchemaV1,
  persistedSchema: consumerReleaseStylePageEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
export const consumerReleaseReadmePageCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseReadmePageSchemaV1,
  persistedSchema: consumerReleaseReadmePageEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
export const consumerReleaseEntryDetailPageCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseEntryDetailPageSchemaV1,
  persistedSchema: consumerReleaseEntryDetailPageEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
export const consumerReleaseStyleDetailPageCodec = createVersionedEnvelopeCodec({
  schemaVersion: ConsumerReleaseContentSchemaVersion,
  dataSchema: consumerReleaseStyleDetailPageSchemaV1,
  persistedSchema: consumerReleaseStyleDetailPageEnvelopeSchemaV1,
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
export type ConsumerReleaseEntryItemV1 = z.infer<
  typeof consumerReleaseEntryItemSchemaV1
>;
export type ConsumerReleaseEntryPageV1 = z.infer<
  typeof consumerReleaseEntryPageSchemaV1
>;
export type ConsumerReleaseAssetPageV1 = z.infer<
  typeof consumerReleaseAssetPageSchemaV1
>;
export type ConsumerReleaseAssetItemV1 = ConsumerReleaseAssetPageV1['items'][number];
export type ConsumerReleaseStylePageV1 = z.infer<
  typeof consumerReleaseStylePageSchemaV1
>;
export type ConsumerReleaseReadmePageV1 = z.infer<
  typeof consumerReleaseReadmePageSchemaV1
>;
export type ConsumerReleaseEntryDetailPageV1 = z.infer<
  typeof consumerReleaseEntryDetailPageSchemaV1
>;
export type ConsumerReleaseStyleDetailPageV1 = z.infer<
  typeof consumerReleaseStyleDetailPageSchemaV1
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

function projectReleaseAssetUrls(
  contentBaseUrl: string,
  document: ReleaseDocumentWire,
): string[] {
  return releaseDocumentAssetEntries(document)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([, { pathname }]) => resolveImmutableContentUrl(contentBaseUrl, pathname));
}

function projectAllReleaseEntries(document: ReleaseDocumentWire) {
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
  return [...worldbookEntries, ...regexEntries];
}

function projectReleaseEntries(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
) {
  const entries = projectAllReleaseEntries(document);
  const preview = entries.slice(0, MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS);
  return materializedReleaseEntriesSchemaV1.parse({
    packageId,
    version,
    entries: preview,
    totalCount: entries.length,
    truncated: preview.length < entries.length,
  });
}

function projectAllReleaseAssets(
  contentBaseUrl: string,
  document: ReleaseDocumentWire,
) {
  return releaseDocumentAssetEntries(document)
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
}

function projectReleaseAssets(
  packageId: string,
  version: string,
  contentBaseUrl: string,
  document: ReleaseDocumentWire,
) {
  const assets = projectAllReleaseAssets(contentBaseUrl, document);
  const preview = assets.slice(0, MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS);
  return materializedReleaseAssetsSchemaV1.parse({
    packageId,
    version,
    assets: preview,
    totalCount: assets.length,
    truncated: preview.length < assets.length,
  });
}

function projectAllReleaseStyles(document: ReleaseDocumentWire) {
  return document.ordering.styleOrder.map((path, ordinal) => {
    const source = document.styles[path];
    if (source === undefined) throw new ReleaseDocumentPresentationError();
    return {
      path,
      ordinal,
      byteLength: utf8Encoder.encode(source).byteLength,
    };
  });
}

function projectReleaseStyles(document: ReleaseDocumentWire) {
  const styles = projectAllReleaseStyles(document);
  const items = styles.slice(0, CONSUMER_RELEASE_STYLE_PAGE_ITEMS);
  return consumerReleaseStylesSchemaV1.parse({
    items,
    totalCount: styles.length,
    truncated: items.length < styles.length,
  });
}

function requirePageOffset(offset: number, totalCount: number): void {
  if (
    !Number.isSafeInteger(offset)
    || offset < 0
    || offset > totalCount
  ) {
    throw new ReleaseDocumentPresentationError();
  }
}

function isUnicodeScalarBoundary(source: string, offset: number): boolean {
  if (offset <= 0 || offset >= source.length) return true;
  const previous = source.charCodeAt(offset - 1);
  const current = source.charCodeAt(offset);
  return !(
    previous >= 0xD800
    && previous <= 0xDBFF
    && current >= 0xDC00
    && current <= 0xDFFF
  );
}

function projectTextPage(source: string, offset: number) {
  requirePageOffset(offset, source.length);
  if (!isUnicodeScalarBoundary(source, offset)) {
    throw new ReleaseDocumentPresentationError();
  }
  let pageSource = '';
  let pageByteLength = 0;
  for (const character of source.slice(offset)) {
    const characterByteLength = utf8Encoder.encode(character).byteLength;
    if (pageByteLength + characterByteLength > CONSUMER_RELEASE_TEXT_PAGE_BYTES) break;
    pageSource += character;
    pageByteLength += characterByteLength;
  }
  if (offset < source.length && pageSource.length === 0) {
    throw new ReleaseDocumentPresentationError();
  }
  const nextOffset = offset + pageSource.length < source.length
    ? offset + pageSource.length
    : null;
  return {
    offset,
    source: pageSource,
    totalLength: source.length,
    totalByteLength: utf8Encoder.encode(source).byteLength,
    nextOffset,
  } as const;
}

/** Projects one bounded inventory page from an already verified document. */
export function projectConsumerReleaseEntryPage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
): ConsumerReleaseEntryPageV1 {
  const entries = projectAllReleaseEntries(document);
  requirePageOffset(offset, entries.length);
  const items = withEntryLabels(
    document,
    entries.slice(offset, offset + CONSUMER_RELEASE_ENTRY_PAGE_ITEMS),
  );
  return consumerReleaseEntryPageSchemaV1.parse({
    packageId,
    version,
    offset,
    items,
    totalCount: entries.length,
    nextOffset: offset + items.length < entries.length
      ? offset + items.length
      : null,
  });
}

/** Projects one bounded asset page with its immutable content URL. */
export function projectConsumerReleaseAssetPage(
  contentBaseUrl: string,
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
): ConsumerReleaseAssetPageV1 {
  const assets = projectAllReleaseAssets(contentBaseUrl, document);
  requirePageOffset(offset, assets.length);
  const items = assets.slice(offset, offset + CONSUMER_RELEASE_ASSET_PAGE_ITEMS);
  return consumerReleaseAssetPageSchemaV1.parse({
    packageId,
    version,
    offset,
    items,
    totalCount: assets.length,
    nextOffset: offset + items.length < assets.length
      ? offset + items.length
      : null,
  });
}

/** Projects one bounded CSS inventory page in exact styleOrder. */
export function projectConsumerReleaseStylePage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
): ConsumerReleaseStylePageV1 {
  const styles = projectAllReleaseStyles(document);
  requirePageOffset(offset, styles.length);
  const items = styles.slice(offset, offset + CONSUMER_RELEASE_STYLE_PAGE_ITEMS);
  return consumerReleaseStylePageSchemaV1.parse({
    packageId,
    version,
    offset,
    items,
    totalCount: styles.length,
    nextOffset: offset + items.length < styles.length
      ? offset + items.length
      : null,
  });
}

/** README continuation is raw Markdown text and is rendered as inert text. */
export function projectConsumerReleaseReadmePage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
): ConsumerReleaseReadmePageV1 {
  if (document.readme === null) {
    if (offset !== 0) throw new ReleaseDocumentPresentationError();
    return consumerReleaseReadmePageSchemaV1.parse({
      packageId,
      version,
      page: null,
    });
  }
  return consumerReleaseReadmePageSchemaV1.parse({
    packageId,
    version,
    page: projectTextPage(document.readme, offset),
  });
}

/**
 * Projects one selected entry. A bounded character/worldbook is emitted once
 * as the shared ModalAsset; Regex and oversized entries retain bounded source
 * pages so no multi-megabyte React payload enters the document.
 */
export function projectConsumerReleaseEntryDetailPage(
  contentBaseUrl: string,
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  entryId: string,
  offset: number,
  collection?: 'opening-presets',
): ConsumerReleaseEntryDetailPageV1 {
  // Presets and runtime entries have separate ID namespaces in shipped documents.
  if (collection === 'opening-presets') {
    const preset = document.openingPresets[entryId];
    if (!preset || offset !== 0) throw new ReleaseDocumentPresentationError();
    return consumerReleaseEntryDetailPageSchemaV1.parse({
      packageId, version, entryId, presentation: 'opening-preset', preset,
    });
  }
  const entry = document.entries[entryId];
  if (!entry) throw new ReleaseDocumentPresentationError();
  const source = JSON.stringify(entry.content, null, 2);
  const page = projectTextPage(source, offset);
  if (
    entry.type !== 'regex'
    && page.totalByteLength <= CONSUMER_RELEASE_TEXT_PAGE_BYTES
  ) {
    if (offset !== 0) throw new ReleaseDocumentPresentationError();
    return consumerReleaseEntryDetailPageSchemaV1.parse({
      presentation: 'modal',
      packageId,
      version,
      entryId,
      allowedImageUrls: projectReleaseAssetUrls(contentBaseUrl, document),
      asset: projectWorkshopModalAsset(
        contentBaseUrl,
        packageId,
        version,
        document,
        entryId,
      ),
    });
  }
  return consumerReleaseEntryDetailPageSchemaV1.parse({
    presentation: 'source',
    packageId,
    version,
    entryId,
    kind: entry.type,
    page,
  });
}

/** Projects only the selected normalized CSS source as a bounded text page. */
export function projectConsumerReleaseStyleDetailPage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  path: string,
  offset: number,
): ConsumerReleaseStyleDetailPageV1 {
  const parsedPath = consumerReleaseStylePathSchemaV1.parse(path);
  const source = document.styles[parsedPath];
  if (source === undefined) throw new ReleaseDocumentPresentationError();
  return consumerReleaseStyleDetailPageSchemaV1.parse({
    packageId,
    version,
    path: parsedPath,
    page: projectTextPage(source, offset),
  });
}

function releaseRelationCandidates(
  document: ReleaseDocumentWire,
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
  document: ReleaseDocumentWire,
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
  workshopPackageInput: RegistryAvailablePackageV1 | RegistryAvailablePackageV3,
  releaseVersion: string,
  documentInput: ReleaseDocumentWire,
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
      allowedImageUrls: projectReleaseAssetUrls(contentBaseUrl, document),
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
 * Provider metadata, signing metadata, and install URLs stay inside the
 * Registry session and cannot cross this presentation boundary; immutable
 * asset content URLs are safe to expose because the session already holds
 * the content base URL.
 */
export function projectConsumerReleaseContent(
  contentBaseUrl: string,
  workshopPackageInput: RegistryAvailablePackageV1 | RegistryAvailablePackageV3,
  releaseVersion: string,
  documentInput: ReleaseDocumentWire,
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
  const styleProjection = projectReleaseStyles(document);
  const allowedImageUrls = projectReleaseAssetUrls(contentBaseUrl, document);

  return consumerReleaseContentSchemaV1.parse({
    packageId,
    version,
    availability: verified.release.availability,
    readme: {
      preview: readmePreview.preview,
      totalByteLength: document.readme === null
        ? 0
        : utf8Encoder.encode(document.readme).byteLength,
      truncated: readmePreview.previewTruncated,
      allowedImageUrls,
    },
    entries: {
      items: withEntryLabels(document, entryProjection.entries),
      totalCount: entryProjection.totalCount,
      truncated: entryProjection.truncated,
    },
    assets: {
      items: assetProjection.assets,
      totalCount: assetProjection.totalCount,
      truncated: assetProjection.truncated,
    },
    styles: styleProjection,
    openingPresets: document.ordering.openingPresetOrder.map((entryId) => {
      const { displayName, scope } = document.openingPresets[entryId]!;
      return { entryId, displayName, scope };
    }),
    relations: projectBoundedReleaseRelations(
      document.dependencies,
      document.conflicts,
    ),
  });
}
