import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';
import { workshopEntryLabelSchema, workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  workshopModalAssetCodecV4,
} from '@daoyuan/domain/modal-asset';
import { z } from 'zod';

import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  WORKSHOP_ENTRY_ORDER_GROUPS,
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopEntryLabel,
  workshopEntryOrderGroup,
  workshopReplacementEntries,
  type WorkshopEntryOrderGroup,
} from '@daoyuan/domain/entry-content/facts';
import { packageIdSchemaV1, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  boundedReleaseRelationsSchemaV1,
  projectBoundedReleaseRelations,
} from './bounded-release-relations';
import { projectWorkshopModalAsset } from './modal-entry-presentation';
import {
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
  publicReleaseAddedEntrySchema,
  publicReleaseAssetSchemaV1,
  publicReleaseReplacementEntrySchema,
  publicReleaseReadmeSchemaV1,
  type PublicReleaseEntry,
} from './contracts';
import {
  releaseDocumentAssetEntries,
  type ReleaseDocument as ReleaseDocumentWire,
} from '@daoyuan/domain/registry/release-document';
import { registryReleaseAvailabilitySchemaV1 } from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_ENTRIES } from '@daoyuan/domain/registry/snapshot-limits';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import type {
  RegistryAvailablePackageReleaseV1,
} from '@daoyuan/domain/registry/snapshot';

import { createReadmePreview } from '@daoyuan/domain/readme-preview';

const RELEASE_ENTRY_PREVIEW_ITEMS = 80;
const RELEASE_ASSET_PREVIEW_ITEMS = 50;
export const CONSUMER_RELEASE_ENTRY_PAGE_ITEMS = 80;
export const CONSUMER_RELEASE_ASSET_PAGE_ITEMS = 50;
export const CONSUMER_RELEASE_STYLE_PAGE_ITEMS = 80;
const CONSUMER_RELEASE_TEXT_PAGE_BYTES = 64 * 1024;

/**
 * Search entry labels/keywords and opening preset text, excluding runtime
 * bodies and assets. A script matches by name only; its code, info and data
 * are bodies. A replacement has no name of its own: it matches by the owner
 * and entry IDs of its target, never by its patch.
 */
export function releaseDocumentMatchesEntryQuery(document: ReleaseDocumentWire, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  const matches = (value: string) => value.toLowerCase().includes(needle);
  for (const [, entry] of workshopAddedEntries(document.entries)) {
    if (matches(workshopEntryLabel(entry))) return true;
    if (isWorkshopEntityEntry(entry)) {
      const { worldbook } = entry.content;
      if ([worldbook.comment, ...worldbook.keys, ...worldbook.secondary_keys].some(matches)) return true;
    }
  }
  for (const [, { target }] of workshopReplacementEntries(document.entries)) {
    if (matches(target.packageId) || matches(target.entryId)) return true;
  }
  const matchesText = (value: unknown): boolean => {
    if (typeof value === 'string') return matches(value);
    return typeof value === 'object' && value !== null && Object.values(value).some(matchesText);
  };
  return Object.values(document.openingPresets).some((preset) => {
    const { values } = preset;
    const openingText = values.opening?.kind === 'fixed' ? values.opening.text : values.opening?.scene;
    return matches(preset.displayName)
      || matchesText(values.protagonist)
      || matchesText(values.companions)
      || ('companion' in values && matchesText(values.companion))
      || matchesText(openingText);
  });
}

const utf8Encoder = new TextEncoder();

/** The kind's release inventory group in signed order: Worldbook/Character, Regex, scripts. */
function releaseEntryGroupIndex(kind: PublicReleaseEntry['kind']): number {
  return WORKSHOP_ENTRY_ORDER_GROUPS.indexOf(workshopEntryOrderGroup(kind));
}

/**
 * Inventory order: the additions in their order groups, each group
 * contiguous by ordinal, then the replacements, which have no slot, by
 * ascending binary entry ID. `fromStart` requires every group to begin at
 * ordinal 0, as the overview preview does; a later page may begin mid-group.
 */
function addReleaseEntryOrderIssues(
  entries: readonly PublicReleaseEntry[],
  fromStart: boolean,
  message: string,
  context: z.RefinementCtx,
): void {
  const entryIds = new Set<string>();
  const nextOrdinal = new Map<WorkshopEntryOrderGroup, number>();
  let currentGroup = 0;
  let previousReplacementId: string | null = null;
  entries.forEach((entry, index) => {
    if (entryIds.has(entry.entryId)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'entryId'],
        message: 'Release entry IDs must be unique',
      });
    }
    entryIds.add(entry.entryId);
    if (entry.operation === 'replace') {
      if (previousReplacementId !== null && compareBinaryText(previousReplacementId, entry.entryId) >= 0) {
        context.addIssue({ code: 'custom', path: [index, 'entryId'], message });
      }
      previousReplacementId = entry.entryId;
      return;
    }
    const group = workshopEntryOrderGroup(entry.kind);
    const groupIndex = releaseEntryGroupIndex(entry.kind);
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


/**
 * Consumer entry projections include the display name extracted from verified content so inventory lists show
 * meaningful titles. A replacement has no name of its own and is labelled by the entry ID of its target. Published
 * Index bytes remain unchanged.
 */
const consumerReleaseEntryItemSchemaV1 = z.discriminatedUnion('operation', [
  publicReleaseAddedEntrySchema.extend({ label: workshopEntryLabelSchema }),
  publicReleaseReplacementEntrySchema.extend({ label: workshopEntryLabelSchema }),
]);

/** Attach display names to consumer entry pages; each entry exists in the verified document. */
function withEntryLabels(
  document: ReleaseDocumentWire,
  items: readonly PublicReleaseEntry[],
): z.infer<typeof consumerReleaseEntryItemSchemaV1>[] {
  return items.map((item) => {
    const entry = document.entries[item.entryId];
    if (!entry) throw new ReleaseDocumentPresentationError();
    return isWorkshopReplacementEntry(entry)
      ? { ...item, label: entry.target.entryId }
      : { ...item, label: workshopEntryLabel(entry) };
  });
}

const projectedReleaseReadmeSchema = z.object({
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

const consumerReleaseReadmeSchemaV1 = projectedReleaseReadmeSchema.superRefine((readme, context) => {
  if (
    readme.preview !== null
    && createReadmePreview(readme.preview).previewTruncated
  ) {
    context.addIssue({
      code: 'custom',
      path: ['preview'],
      message: 'README preview exceeds its parsed AST node limit',
    });
  }
});

const consumerReleaseEntriesSchemaV1 = z.object({
  items: z.array(consumerReleaseEntryItemSchemaV1)
    .max(RELEASE_ENTRY_PREVIEW_ITEMS)
    .superRefine((items, context) => addReleaseEntryOrderIssues(
      items,
      true,
      'Release entry preview order must remain contiguous',
      context,
    )),
  totalCount: z.number().int().nonnegative().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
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
    .max(RELEASE_ASSET_PREVIEW_ITEMS)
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
  totalCount: z.number().int().nonnegative().safe(),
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


const consumerOpeningPresetSummarySchema = z.object({
  entryId: entryIdSchema,
  displayName: workshopNormalizedLabelSchema.max(256),
  scope: z.enum(['complete', 'partial']),
});

export const consumerReleaseContentSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1,
  readme: consumerReleaseReadmeSchemaV1,
  entries: consumerReleaseEntriesSchemaV1,
  assets: consumerReleaseAssetsSchemaV1,
  styles: consumerReleaseStylesSchemaV1,
  openingPresets: z.array(consumerOpeningPresetSummarySchema).max(OPENING_PRESETS_PER_PACKAGE).optional(),
  relations: boundedReleaseRelationsSchemaV1,
});

const projectedReleaseContentSchema = consumerReleaseContentSchemaV1.extend({ readme: projectedReleaseReadmeSchema });

const consumerPageOffsetSchemaV1 = z.number().int().nonnegative().safe();
/** Client-session request schemas, re-exported across the content-domain boundary. */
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

const consumerReleaseEntryPageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  offset: consumerPageOffsetSchemaV1,
  items: z.array(consumerReleaseEntryItemSchemaV1)
    .max(CONSUMER_RELEASE_ENTRY_PAGE_ITEMS)
    .superRefine((items, context) => addReleaseEntryOrderIssues(
      items,
      false,
      'Consumer release entry page must preserve release order',
      context,
    )),
  totalCount: z.number().int().nonnegative().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
  nextOffset: consumerPageOffsetSchemaV1.nullable(),
}).superRefine((page, context) => addConsumerPageBoundsIssues({
  offset: page.offset,
  visibleCount: page.items.length,
  totalCount: page.totalCount,
  nextOffset: page.nextOffset,
  pageLimit: CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
}, context));

const consumerReleaseAssetPageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  offset: consumerPageOffsetSchemaV1,
  items: consumerReleaseAssetsSchemaV1.shape.items
    .max(CONSUMER_RELEASE_ASSET_PAGE_ITEMS),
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
  totalCount: z.number().int().nonnegative().safe(),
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

const consumerReleaseReadmePageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  page: consumerTextPageSchemaV1.nullable(),
});

const consumerReleaseEntryDetailCommonShapeV1 = {
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  entryId: entryIdSchema,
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

const consumerReleaseEntrySourcePageShapeV1 = {
  ...consumerReleaseEntryDetailCommonShapeV1,
  presentation: z.literal('source'),
  kind: publicReleaseAddedEntrySchema.shape.kind,
  page: consumerTextPageSchemaV1,
} as const;

/**
 * An entry shown as bounded source text: an addition's body, or a
 * replacement's target and ordered patch, `{ target, patch }`. The target is
 * restated so a later page of a long patch still names it.
 */
const consumerReleaseEntrySourcePageSchemaV1 = z.discriminatedUnion('operation', [
  z.object({ ...consumerReleaseEntrySourcePageShapeV1, operation: z.literal('add') }),
  z.object({
    ...consumerReleaseEntrySourcePageShapeV1,
    operation: z.literal('replace'),
    target: publicReleaseReplacementEntrySchema.shape.target,
  }),
]);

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

const consumerReleaseStyleDetailPageSchemaV1 = z.object({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  path: draftStylePathSchemaV1,
  page: consumerTextPageSchemaV1,
});

export type ConsumerReleaseContentV1 = z.infer<
  typeof consumerReleaseContentSchemaV1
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
  constructor(options?: ErrorOptions, message = 'ReleaseDocument cannot be projected safely') {
    super(message, options);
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

/**
 * The additions in signed inventory order, ordinals restarting in each signed
 * ordering, then the replacements by ascending binary entry ID.
 */
function projectAllReleaseEntries(document: ReleaseDocumentWire): PublicReleaseEntry[] {
  const project = (entryId: string, ordinal: number): PublicReleaseEntry => {
    const selected = document.entries[entryId];
    // A verified ordering lists only additions.
    if (!selected || isWorkshopReplacementEntry(selected)) throw new ReleaseDocumentPresentationError();
    return {
      entryId,
      kind: selected.type,
      operation: 'add',
      ordinal,
      defaultEnabled: selected.defaultEnabled,
    };
  };
  return [
    ...WORKSHOP_ENTRY_ORDERING_KEYS.flatMap((key) => document.ordering[key].map(project)),
    ...workshopReplacementEntries(document.entries).map(([entryId, { type, target }]): PublicReleaseEntry => ({
      entryId,
      kind: type,
      operation: 'replace',
      target: { packageId: target.packageId, entryId: target.entryId },
    })),
  ];
}

function projectReleaseEntries(
  document: ReleaseDocumentWire,
) {
  const entries = projectAllReleaseEntries(document);
  const preview = entries.slice(0, RELEASE_ENTRY_PREVIEW_ITEMS);
  return {
    entries: preview,
    totalCount: entries.length,
    truncated: preview.length < entries.length,
  };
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
  contentBaseUrl: string,
  document: ReleaseDocumentWire,
) {
  const assets = projectAllReleaseAssets(contentBaseUrl, document);
  const preview = assets.slice(0, RELEASE_ASSET_PREVIEW_ITEMS);
  return {
    assets: preview,
    totalCount: assets.length,
    truncated: preview.length < assets.length,
  };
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

function projectReleaseStyles(document: ReleaseDocumentWire): z.infer<typeof consumerReleaseStylesSchemaV1> {
  const styles = projectAllReleaseStyles(document);
  const items = styles.slice(0, CONSUMER_RELEASE_STYLE_PAGE_ITEMS);
  return {
    items,
    totalCount: styles.length,
    truncated: items.length < styles.length,
  };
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
 * as the shared ModalAsset; Regex, script and oversized entries retain bounded
 * source pages so no multi-megabyte React payload enters the document. Script
 * source is inert JSON text; nothing here or in its renderers executes it. A
 * replacement has no body: its source is its target and ordered patch.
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
  if (isWorkshopReplacementEntry(entry)) {
    const { target, patch } = entry;
    return consumerReleaseEntryDetailPageSchemaV1.parse({
      presentation: 'source',
      operation: 'replace',
      packageId,
      version,
      entryId,
      kind: entry.type,
      target,
      page: projectTextPage(JSON.stringify({ target, patch }, null, 2), offset),
    });
  }
  const source = JSON.stringify(entry.content, null, 2);
  const page = projectTextPage(source, offset);
  if (
    isWorkshopEntityEntry(entry)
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
    operation: 'add',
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
  const parsedPath = draftStylePathSchemaV1.parse(path);
  const source = document.styles[parsedPath];
  if (source === undefined) throw new ReleaseDocumentPresentationError();
  return consumerReleaseStyleDetailPageSchemaV1.parse({
    packageId,
    version,
    path: parsedPath,
    page: projectTextPage(source, offset),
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
  release: Pick<RegistryAvailablePackageReleaseV1, 'availability'>,
  document: ReleaseDocumentWire,
): ConsumerReleaseContentV1 {
  const { id: packageId, version } = document.package;
  const entryProjection = projectReleaseEntries(document);
  const assetProjection = projectReleaseAssets(
    contentBaseUrl,
    document,
  );
  const readmePreview = createReadmePreview(document.readme);
  const styleProjection = projectReleaseStyles(document);
  const allowedImageUrls = projectReleaseAssetUrls(contentBaseUrl, document);

  return projectedReleaseContentSchema.parse({
    packageId,
    version,
    availability: release.availability,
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
