import { workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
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
import { projectWorkshopModalAsset, type ReleaseImagesByUrl } from './modal-entry-presentation';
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
  for (const [, { target }] of replacementEntries(document)) {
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
    .max(CONSUMER_RELEASE_ENTRY_PAGE_ITEMS)
    .superRefine((items, context) => addReleaseEntryOrderIssues(
      items, true, 'Release entry preview order must remain contiguous', context,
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
    .max(CONSUMER_RELEASE_ASSET_PAGE_ITEMS)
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
export const consumerReleaseContentViewSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('entries'), offset: consumerPageOffsetSchemaV1.max(RELEASE_DOCUMENT_MAX_ENTRIES) }),
  z.object({ kind: z.literal('assets'), offset: consumerPageOffsetSchemaV1.max(MAX_PUBLIC_RELEASE_ASSET_ITEMS) }),
  z.object({ kind: z.literal('styles'), offset: consumerPageOffsetSchemaV1 }),
  z.object({ kind: z.literal('readme'), offset: consumerPageOffsetSchemaV1 }),
  z.object({
    kind: z.literal('entry-detail'),
    collection: z.literal('opening-presets').optional(),
    entryId: entryIdSchema,
    offset: consumerPageOffsetSchemaV1,
  }),
  z.object({ kind: z.literal('style-detail'), path: draftStylePathSchemaV1, offset: consumerPageOffsetSchemaV1 }),
]);
export type ConsumerReleaseContentViewV1 = Readonly<z.output<typeof consumerReleaseContentViewSchemaV1>>;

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

function inventoryPageSchema<Item extends z.ZodType>(
  items: z.ZodArray<Item>,
  limit: number,
  totalCount = z.number().int().nonnegative().safe(),
) {
  return z.object({
    packageId: packageIdSchemaV1,
    version: packageVersionSchema,
    offset: consumerPageOffsetSchemaV1,
    items: items.max(limit),
    totalCount,
    nextOffset: consumerPageOffsetSchemaV1.nullable(),
  }).superRefine((page, context) => {
    const expectedEnd = Math.min(page.offset + limit, page.totalCount);
    const expectedNext = expectedEnd < page.totalCount ? expectedEnd : null;
    if (page.offset > page.totalCount || page.items.length !== expectedEnd - page.offset || page.nextOffset !== expectedNext) {
      context.addIssue({
        code: 'custom',
        path: ['nextOffset'],
        message: 'Consumer release page bounds are inconsistent',
      });
    }
  });
}

const consumerReleaseEntryPageSchemaV1 = inventoryPageSchema(
  z.array(consumerReleaseEntryItemSchemaV1).superRefine((items, context) => addReleaseEntryOrderIssues(
    items, false, 'Consumer release entry page must preserve release order', context,
  )),
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  z.number().int().nonnegative().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
);

const consumerReleaseAssetPageSchemaV1 = inventoryPageSchema(
  consumerReleaseAssetsSchemaV1.shape.items,
  CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
  z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
);

export const consumerReleaseStylePageSchemaV1 = inventoryPageSchema(
  z.array(consumerReleaseStyleItemSchemaV1).superRefine(addReleaseStylePageIssues),
  CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
).superRefine((page, context) => {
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
 * replacement's target and signed edits. The target is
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

// A session reuses the verified document for the overview, search and every
// page. Replacement IDs have no signed ordering, so index them once.
type ReplacementEntries = ReturnType<typeof workshopReplacementEntries<ReleaseDocumentWire['entries'][string]>>;
const replacementsByDocument = new WeakMap<ReleaseDocumentWire, ReplacementEntries>();

function replacementEntries(document: ReleaseDocumentWire): ReplacementEntries {
  let entries = replacementsByDocument.get(document);
  if (!entries) {
    entries = workshopReplacementEntries(document.entries);
    replacementsByDocument.set(document, entries);
  }
  return entries;
}

/** Ordinals restart in each signed ordering. Only read entries inside this page. */
function projectReleaseEntryRange<Item>(
  document: ReleaseDocumentWire,
  offset: number,
  limit: number,
  project: (row: PublicReleaseEntry, entry: ReleaseDocumentWire['entries'][string]) => Item,
) {
  const items: Item[] = [];
  let totalCount = 0;
  for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) {
    const group = document.ordering[key];
    const start = Math.max(0, offset - totalCount);
    const end = Math.min(group.length, offset + limit - totalCount);
    totalCount += group.length;
    for (let ordinal = start; ordinal < end; ordinal += 1) {
      const entryId = group[ordinal];
      const entry = document.entries[entryId];
      if (!entry || isWorkshopReplacementEntry(entry)) throw new ReleaseDocumentPresentationError();
      items.push(project({ entryId, operation: 'add', kind: entry.type, ordinal, defaultEnabled: entry.defaultEnabled }, entry));
    }
  }
  // Replacements follow all signed orderings, without consuming an ordinal.
  const replacements = replacementEntries(document);
  const start = Math.max(0, offset - totalCount);
  const end = Math.min(replacements.length, offset + limit - totalCount);
  for (let index = start; index < end; index += 1) {
    const [entryId, entry] = replacements[index]!;
    items.push(project({ entryId, operation: 'replace', kind: entry.type, target: entry.target }, entry));
  }
  totalCount += replacements.length;
  requirePageOffset(offset, totalCount);
  return { items, totalCount };
}

export function projectPublicReleaseEntries(document: ReleaseDocumentWire): PublicReleaseEntry[] {
  return projectReleaseEntryRange(document, 0, RELEASE_DOCUMENT_MAX_ENTRIES, row => row).items;
}

function projectConsumerEntries(document: ReleaseDocumentWire, offset: number) {
  return projectReleaseEntryRange(document, offset, CONSUMER_RELEASE_ENTRY_PAGE_ITEMS, (row, entry) => ({
    ...row, label: isWorkshopReplacementEntry(entry) ? entry.target.entryId : workshopEntryLabel(entry),
  }));
}

/** Shared by the session's overview, asset pages, image allowlist and public responses. */
export function projectOrderedReleaseAssets(
  contentBaseUrl: string,
  document: ReleaseDocumentWire,
): ConsumerReleaseAssetItemV1[] {
  const base = registryContentBaseUrlSchema.parse(contentBaseUrl);
  return releaseDocumentAssetEntries(document)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([assetId, asset]) => {
      const url = new URL(asset.pathname, base).toString();
      if (url !== `${base}${asset.pathname}`) throw new ReleaseDocumentPresentationError();
      return {
        assetId,
        label: asset.label,
        path: asset.path,
        blobId: asset.blobId,
        sha256: asset.sha256,
        mimeType: asset.mediaType,
        width: asset.width,
        height: asset.height,
        byteLength: asset.byteLength,
        url,
      };
    });
}

function projectReleaseStyles(document: ReleaseDocumentWire, offset: number) {
  const order = document.ordering.styleOrder;
  requirePageOffset(offset, order.length);
  const items = order.slice(offset, offset + CONSUMER_RELEASE_STYLE_PAGE_ITEMS).map((path, index) => {
    const source = document.styles[path];
    if (source === undefined) throw new ReleaseDocumentPresentationError();
    return { path, ordinal: offset + index, byteLength: utf8Encoder.encode(source).byteLength };
  });
  return { items, totalCount: order.length };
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

/** One complete text source that pages are cut from, with its exact UTF-8 length. */
export type ConsumerReleaseTextSource = Readonly<{ source: string; byteLength: number }>;

/**
 * Supplies the source of one selection of a release. `selection` names its
 * namespace and identifier; `format` produces the source when the reader holds
 * none for it. A session keeps the active selection's source while it pages.
 */
export type ConsumerReleaseTextSourceReader = (
  selection: string,
  format: () => string,
) => ConsumerReleaseTextSource;

export function measureConsumerReleaseTextSource(source: string): ConsumerReleaseTextSource {
  return Object.freeze({ source, byteLength: utf8Encoder.encode(source).byteLength });
}

const formatEverySource: ConsumerReleaseTextSourceReader = (_selection, format) => (
  measureConsumerReleaseTextSource(format())
);

/** The inert source of an entry: an addition's content, or a replacement's target and ordered patch. */
function formatReleaseEntrySource(entry: ReleaseDocumentWire['entries'][string]): string {
  return JSON.stringify(
    isWorkshopReplacementEntry(entry) ? workshopReplacementDocument(entry) : entry.content,
    null,
    2,
  );
}

function projectTextPage({ source, byteLength: totalByteLength }: ConsumerReleaseTextSource, offset: number) {
  requirePageOffset(offset, source.length);
  if (!isUnicodeScalarBoundary(source, offset)) {
    throw new ReleaseDocumentPresentationError();
  }
  const remaining = source.slice(offset);
  // encodeInto stops before a partial UTF-8 scalar and reports UTF-16 code units.
  const read = totalByteLength <= CONSUMER_RELEASE_TEXT_PAGE_BYTES
    ? remaining.length
    : utf8Encoder.encodeInto(remaining, new Uint8Array(CONSUMER_RELEASE_TEXT_PAGE_BYTES)).read;
  const pageSource = remaining.slice(0, read);
  const nextOffset = offset + read < source.length ? offset + read : null;
  return {
    offset,
    source: pageSource,
    totalLength: source.length,
    totalByteLength,
    nextOffset,
  } as const;
}

function inventoryPage<Item>(
  packageId: string,
  version: string,
  offset: number,
  { items, totalCount }: Readonly<{ items: readonly Item[]; totalCount: number }>,
) {
  const end = offset + items.length;
  return { packageId, version, offset, items, totalCount, nextOffset: end < totalCount ? end : null };
}

/** Projects one bounded inventory page from an already verified document. */
export function projectConsumerReleaseEntryPage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
): ConsumerReleaseEntryPageV1 {
  return consumerReleaseEntryPageSchemaV1.parse(
    inventoryPage(packageId, version, offset, projectConsumerEntries(document, offset)),
  );
}

/** Projects one bounded asset page with its immutable content URL. */
export function projectConsumerReleaseAssetPage(
  packageId: string,
  version: string,
  assets: readonly ConsumerReleaseAssetItemV1[],
  offset: number,
): ConsumerReleaseAssetPageV1 {
  requirePageOffset(offset, assets.length);
  const items = assets.slice(offset, offset + CONSUMER_RELEASE_ASSET_PAGE_ITEMS);
  return consumerReleaseAssetPageSchemaV1.parse(inventoryPage(packageId, version, offset, {
    items, totalCount: assets.length,
  }));
}

/** Projects one bounded CSS inventory page in exact styleOrder. */
export function projectConsumerReleaseStylePage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
): ConsumerReleaseStylePageV1 {
  return consumerReleaseStylePageSchemaV1.parse(
    inventoryPage(packageId, version, offset, projectReleaseStyles(document, offset)),
  );
}

/** README continuation is raw Markdown text and is rendered as inert text. */
export function projectConsumerReleaseReadmePage(
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  offset: number,
  totalByteLength?: number,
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
    page: projectTextPage(totalByteLength === undefined
      ? measureConsumerReleaseTextSource(document.readme)
      : { source: document.readme, byteLength: totalByteLength }, offset),
  });
}

/**
 * Projects one selected entry. A bounded character/worldbook is emitted once
 * as the shared ModalAsset; Regex, script and oversized entries retain bounded
 * source pages so no multi-megabyte React payload enters the document. Script
 * source is inert JSON text; nothing here or in its renderers executes it. A
 * replacement has no body: its source is its target and ordered patch.
 * `readSource` supplies the formatted source; by default each page formats it.
 */
export function projectConsumerReleaseEntryDetailPage(
  imagesByUrl: ReleaseImagesByUrl,
  packageId: string,
  version: string,
  document: ReleaseDocumentWire,
  entryId: string,
  offset: number,
  collection?: 'opening-presets',
  readSource: ConsumerReleaseTextSourceReader = formatEverySource,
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
  const page = projectTextPage(readSource(`entry\u0000${entryId}`, () => formatReleaseEntrySource(entry)), offset);
  if (isWorkshopReplacementEntry(entry)) {
    const { target } = entry;
    return consumerReleaseEntryDetailPageSchemaV1.parse({
      presentation: 'source',
      operation: 'replace',
      packageId,
      version,
      entryId,
      kind: entry.type,
      target,
      page,
    });
  }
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
      allowedImageUrls: Array.from(imagesByUrl.keys()),
      asset: projectWorkshopModalAsset(imagesByUrl, packageId, version, entry, entryId),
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
  readSource: ConsumerReleaseTextSourceReader = formatEverySource,
): ConsumerReleaseStyleDetailPageV1 {
  const parsedPath = draftStylePathSchemaV1.parse(path);
  const source = document.styles[parsedPath];
  if (source === undefined) throw new ReleaseDocumentPresentationError();
  return consumerReleaseStyleDetailPageSchemaV1.parse({
    packageId,
    version,
    path: parsedPath,
    page: projectTextPage(readSource(`style\u0000${parsedPath}`, () => source), offset),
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
  assets: readonly ConsumerReleaseAssetItemV1[],
  release: Pick<RegistryAvailablePackageReleaseV1, 'availability'>,
  document: ReleaseDocumentWire,
): ConsumerReleaseContentV1 {
  const { id: packageId, version } = document.package;
  const entries = projectConsumerEntries(document, 0);
  const assetItems = assets.slice(0, CONSUMER_RELEASE_ASSET_PAGE_ITEMS);
  const readmePreview = createReadmePreview(document.readme);
  const styles = projectReleaseStyles(document, 0);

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
      allowedImageUrls: assets.map(({ url }) => url),
    },
    entries: { ...entries, truncated: entries.items.length < entries.totalCount },
    assets: { items: assetItems, totalCount: assets.length, truncated: assetItems.length < assets.length },
    styles: { ...styles, truncated: styles.items.length < styles.totalCount },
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
