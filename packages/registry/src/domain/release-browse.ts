import * as z from 'zod';

import { publicReleaseImageDimensionsSchema } from '@daoyuan/domain/assets';
import { workshopReleaseDocumentEntrySchemaAt } from '@daoyuan/domain/dymod/contracts';
import { workshopEntryLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityAddition } from '@daoyuan/domain/entry-content/facts';
import { workshopModalAssetDataSchemaV4 } from '@daoyuan/domain/modal-asset';
import { entryIdSchema, sha256Schema, stylePathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { OPENING_PRESETS_PER_PACKAGE, openingPresetContentSchema, openingPresetDataSchema } from '@daoyuan/domain/opening/contracts';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/domain/readme-preview/limits';
import { registryReleaseAvailabilitySchemaV1 } from '@daoyuan/domain/registry/release-availability';
import type { RegistryAvailablePackageReleaseV6 } from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_ENTRIES } from '@daoyuan/domain/registry/snapshot-limits';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import {
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
  addReleaseAssetOrderIssues,
  addReleaseEntryOrderIssues,
  publicReleasePartitionIdentityShapeV1,
  publicReleaseAddedEntrySchema,
  publicReleaseAssetSchemaV1,
  publicReleaseReplacementEntrySchema,
  publicReleaseReadmeSchemaV1,
} from './contracts';
import {
  CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
} from './release-content-pages';
import { registryExactReleaseApiPath } from './routes';

const utf8Encoder = new TextEncoder();

/**
 * Consumer entry projections include the display name extracted from verified content so inventory lists show
 * meaningful titles. A replacement has no name of its own and is labelled by the entry ID of its target. Published
 * Index bytes remain unchanged.
 */
const consumerReleaseEntryItemSchemaV1 = z.discriminatedUnion('operation', [
  publicReleaseAddedEntrySchema.extend({ label: workshopEntryLabelSchema }),
  publicReleaseReplacementEntrySchema.extend({ label: workshopEntryLabelSchema }),
]);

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

// Keep only the gallery fields and the ID that fixes the release's asset order.
const { assetId, label } = publicReleaseAssetSchemaV1.shape;
const galleryAsset = publicReleaseImageDimensionsSchema.extend({ assetId, label });

const consumerReleaseStyleItemSchemaV1 = z.object({
  path: stylePathSchemaV1,
  ordinal: z.number().int().nonnegative().safe(),
  byteLength: z.number().int().nonnegative().safe(),
});

const consumerPageOffsetSchemaV1 = z.number().int().nonnegative().safe();
/** One canonical GET per view. No query text or local configuration crosses this boundary. */
const consumerReleaseContentViewSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('overview') }),
  z.object({ kind: z.literal('search'), offset: consumerPageOffsetSchemaV1 }),
  z.object({ kind: z.literal('entries'), offset: consumerPageOffsetSchemaV1.max(RELEASE_DOCUMENT_MAX_ENTRIES) }),
  z.object({ kind: z.literal('assets'), offset: consumerPageOffsetSchemaV1.max(MAX_PUBLIC_RELEASE_ASSET_ITEMS) }),
  z.object({ kind: z.literal('styles'), offset: consumerPageOffsetSchemaV1 }),
  z.object({ kind: z.literal('readme'), offset: consumerPageOffsetSchemaV1 }),
  z.object({
    kind: z.literal('entry-detail'),
    collection: z.literal('opening-presets').optional(),
    entryId: entryIdSchema,
  }),
  z.object({ kind: z.literal('style-detail'), path: stylePathSchemaV1 }),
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
  if (byteLength > MAX_README_PREVIEW_BYTES) {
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
  sizing: 'fixed' | 'text-budget' = 'fixed',
) {
  return z.object({
    offset: consumerPageOffsetSchemaV1,
    items: items.max(limit),
    totalCount,
    nextOffset: consumerPageOffsetSchemaV1.nullable(),
  }).superRefine((page, context) => {
    const end = page.offset + page.items.length;
    const continues = end < page.totalCount;
    const minimum = sizing === 'fixed' ? limit : 1;
    if (end > page.totalCount || (continues && page.items.length < minimum) || page.nextOffset !== (continues ? end : null)) {
      context.addIssue({
        code: 'custom',
        path: ['nextOffset'],
        message: 'Consumer release page bounds are inconsistent',
      });
    }
  });
}

function entryPageSchema(fromStart: boolean) {
  return inventoryPageSchema(
    z.array(consumerReleaseEntryItemSchemaV1).superRefine((items, context) => addReleaseEntryOrderIssues(
      items, fromStart, 'Consumer release entry page must preserve release order', context,
    )),
    CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
    z.number().int().nonnegative().max(RELEASE_DOCUMENT_MAX_ENTRIES).safe(),
    'text-budget',
  );
}

const consumerReleaseEntryPageSchemaV1 = entryPageSchema(false);

const consumerReleaseAssetPageSchemaV1 = inventoryPageSchema(
  z.array(galleryAsset).superRefine(addReleaseAssetOrderIssues),
  CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
  z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
);

const consumerReleaseStylePageSchemaV1 = inventoryPageSchema(
  z.array(consumerReleaseStyleItemSchemaV1),
  CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
).superRefine(({ items, offset }, context) => {
  const paths = new Set<string>();
  items.forEach(({ path, ordinal }, index) => {
    if (paths.has(path)) {
      context.addIssue({
        code: 'custom',
        path: ['items', index, 'path'],
        message: 'Consumer release style paths must be unique',
      });
    }
    paths.add(path);
    if (ordinal !== offset + index) {
      context.addIssue({
        code: 'custom',
        path: ['items', index, 'ordinal'],
        message: 'Consumer release styles must preserve styleOrder',
      });
    }
  });
});

const [completePreset, partialPreset] = openingPresetDataSchema.options;
const presetSummary = z.discriminatedUnion('scope', [
  completePreset.omit({ values: true }),
  partialPreset.omit({ values: true }),
]);

const startsInventory = ({ offset }: { offset: number }) => offset === 0;

/** The first page of each inventory starts at zero and uses its continuation contract. */
const consumerReleaseContentSchemaV1 = z.object({
  readme: consumerReleaseReadmeSchemaV1,
  entries: entryPageSchema(true).refine(startsInventory),
  assets: consumerReleaseAssetPageSchemaV1.refine(startsInventory),
  styles: consumerReleaseStylePageSchemaV1.refine(startsInventory),
  openingPresets: z.array(presetSummary).max(OPENING_PRESETS_PER_PACKAGE),
});

const consumerReleaseReadmePageSchemaV1 = z.object({
  page: consumerTextPageSchemaV1.nullable(),
  allowedImageUrls: consumerReleaseReadmeSchemaV1.shape.allowedImageUrls,
});

// Share the release's own discriminators and its exact patch and resource rules.
// An entity addition travels only as a ModalAsset.
const entryDetailSchema = z.discriminatedUnion('presentation', [
  z.object({
    presentation: z.literal('modal'),
    asset: workshopModalAssetDataSchemaV4,
  }),
  z.object({
    presentation: z.literal('entry'),
    entryId: entryIdSchema,
    entry: workshopReleaseDocumentEntrySchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).transform((entry, context) => {
      if (!isWorkshopEntityAddition(entry)) return entry;
      context.addIssue({ code: 'custom', message: 'An entity needs a modal presentation' });
      return z.NEVER;
    }),
  }),
  z.object({
    presentation: z.literal('opening-preset'),
    entryId: entryIdSchema,
    preset: openingPresetContentSchema,
  }),
]);

const viewSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('overview'), projection: consumerReleaseContentSchemaV1 }),
  z.object({ kind: z.literal('entries'), projection: consumerReleaseEntryPageSchemaV1 }),
  z.object({ kind: z.literal('assets'), projection: consumerReleaseAssetPageSchemaV1 }),
  z.object({ kind: z.literal('styles'), projection: consumerReleaseStylePageSchemaV1 }),
  z.object({ kind: z.literal('readme'), projection: consumerReleaseReadmePageSchemaV1 }),
  z.object({ kind: z.literal('entry-detail'), projection: entryDetailSchema }),
  z.object({ kind: z.literal('style-detail'), projection: z.object({ path: stylePathSchemaV1, css: normalizedTextSchema }) }),
  z.object({
    kind: z.literal('search'),
    projection: z.object({
      offset: consumerPageOffsetSchemaV1,
      texts: z.array(z.string()),
      nextOffset: consumerPageOffsetSchemaV1.nullable(),
    }).refine(({ offset, texts, nextOffset }) => nextOffset === null || (texts.length > 0 && nextOffset === offset + texts.length)),
  }),
]);

const releaseIdentity = z.object({
  ...publicReleasePartitionIdentityShapeV1,
  availability: registryReleaseAvailabilitySchemaV1,
  documentSha256: sha256Schema,
});

export type ReleaseBrowseIdentity = z.infer<typeof releaseIdentity>;

/** The digest binds these display fields to an exact published document. It is never installation evidence. */
export function releaseBrowseIdentity(packageId: string, release: Pick<RegistryAvailablePackageReleaseV6, 'version' | 'availability' | 'releaseDocument'>): ReleaseBrowseIdentity {
  return { packageId, version: release.version, availability: release.availability, documentSha256: release.releaseDocument.sha256 };
}

export const releaseBrowseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: releaseIdentity.extend({ view: viewSchema }),
});

export type ReleaseBrowseView = z.infer<typeof viewSchema>;
export type ConsumerReleaseEntryDetail = z.infer<typeof entryDetailSchema>;
export type ConsumerReleaseContentV1 = z.infer<typeof consumerReleaseContentSchemaV1>;
export type ConsumerReleaseEntryPageV1 = ConsumerReleaseContentV1['entries'];
export type ConsumerReleaseAssetItemV1 = ConsumerReleaseContentV1['assets']['items'][number];
export type ConsumerReleaseStylePageV1 = ConsumerReleaseContentV1['styles'];
export type ConsumerReleaseReadmePageV1 = z.infer<typeof consumerReleaseReadmePageSchemaV1>;

export function releaseBrowseUrl(
  { packageId, version }: Pick<ReleaseBrowseIdentity, 'packageId' | 'version'>,
  view: ConsumerReleaseContentViewV1,
): string {
  const query = new URLSearchParams({ kind: view.kind });
  if ('offset' in view) query.set('offset', String(view.offset));
  if (view.kind === 'entry-detail') {
    query.set('entryId', view.entryId);
    if (view.collection) query.set('collection', view.collection);
  }
  if (view.kind === 'style-detail') query.set('path', view.path);
  return `${registryExactReleaseApiPath(packageId, version)}/browse?${query}`;
}

/** Re-encoding rejects duplicates, aliases, noncanonical offsets and unrelated parameters. */
export function readReleaseBrowseView(url: URL, identity: Pick<ReleaseBrowseIdentity, 'packageId' | 'version'>): ConsumerReleaseContentViewV1 | null {
  const query = url.searchParams;
  const parsed = consumerReleaseContentViewSchemaV1.safeParse({
    ...Object.fromEntries(query),
    ...(query.has('offset') ? { offset: Number(query.get('offset')) } : {}),
  });
  return parsed.success && releaseBrowseUrl(identity, parsed.data) === url.pathname + url.search
    ? parsed.data : null;
}

/** A valid response for a different page, entry or namespace is not this read's result. */
export function releaseBrowseViewMatches<Request extends ConsumerReleaseContentViewV1>(
  identity: ReleaseBrowseIdentity,
  request: Request,
  view: ReleaseBrowseView,
): view is Extract<ReleaseBrowseView, { kind: Request['kind'] }> {
  if (request.kind !== view.kind) return false;
  switch (view.kind) {
    case 'overview': return true;
    case 'entries':
    case 'styles':
    case 'assets':
    case 'search': return 'offset' in request && request.offset === view.projection.offset
      && (view.kind !== 'search' || identity.availability === 'available');
    case 'readme': return 'offset' in request && request.offset === (view.projection.page?.offset ?? 0);
    case 'style-detail': return request.kind === 'style-detail' && request.path === view.projection.path;
    case 'entry-detail': {
      const detail = view.projection;
      if (request.kind !== 'entry-detail'
        || (request.collection === 'opening-presets') !== (detail.presentation === 'opening-preset')) return false;
      if (detail.presentation !== 'modal') return request.entryId === detail.entryId;
      const { packageId, version, entryId } = detail.asset;
      return identity.availability === 'yanked' && packageId === identity.packageId && version === identity.version && entryId === request.entryId;
    }
  }
}

/** Compares text by text, so a query never matches across two of them. */
export function entrySearchTextsMatch(texts: readonly string[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle !== '' && texts.some((text) => text.includes(needle));
}
