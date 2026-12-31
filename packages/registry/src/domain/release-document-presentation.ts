import { codeUnitCut } from '@daoyuan/schema/text';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  isWorkshopEntityAddition,
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopEntryLabel,
  workshopReplacementEntries,
} from '@daoyuan/domain/entry-content/facts';
import { createReadmePreviewWithImages, markdownImageUrls } from '@daoyuan/domain/readme-preview';
import { MAX_README_PREVIEW_BYTES } from '@daoyuan/domain/readme-preview/limits';
import type { ReleaseDocument, ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import { releaseImageIndex } from '@daoyuan/domain/registry/release-managed-images';
import { RELEASE_DOCUMENT_MAX_ENTRIES } from '@daoyuan/domain/registry/snapshot-limits';

import { projectWorkshopModalAsset } from './modal-entry-presentation';
import {
  CONSUMER_RELEASE_ASSET_PAGE_ITEMS,
  CONSUMER_RELEASE_ENTRY_PAGE_ITEMS,
  CONSUMER_RELEASE_STYLE_PAGE_ITEMS,
} from './release-content-pages';
import type { PublicReleaseEntry, PublicReleaseAssetsV1 } from './contracts';
import {
  releaseBrowseCodec,
  releaseBrowseIdentity,
  type ConsumerReleaseContentV1,
  type ConsumerReleaseEntryDetail,
  type ConsumerReleaseContentViewV1,
  type ReleaseBrowseIdentity,
  type ReleaseBrowseView,
} from './release-browse';

const utf8Encoder = new TextEncoder();

// Compute each part only on demand. A cache entry has the lifetime of its
// verified document and holds neither a syntax tree nor an authenticated origin.
const projections = new WeakMap<ReleaseDocument, {
  replacements?: ReturnType<typeof workshopReplacementEntries<ReleaseDocumentEntry>>;
  readmeBytes?: number;
  preview?: ReturnType<typeof createReadmePreviewWithImages>;
  search?: readonly string[];
}>();

function parts(document: ReleaseDocument) {
  let cached = projections.get(document);
  if (!cached) {
    cached = {};
    if (Object.isFrozen(document)) projections.set(document, cached);
  }
  return cached;
}

function replacementEntries(document: ReleaseDocument) {
  return parts(document).replacements ??= workshopReplacementEntries(document.entries);
}

function readmeBytes(document: ReleaseDocument) {
  return parts(document).readmeBytes ??= document.readme === null ? 0 : utf8Encoder.encode(document.readme).byteLength;
}

function previewOf(document: ReleaseDocument) {
  return parts(document).preview ??= createReadmePreviewWithImages(document.readme);
}

/**
 * Keep the first occurrence of each searchable value, in inventory order.
 * Only labels, entity keywords, replacement targets and preset text are
 * searchable. A script body or a patch must never enter the list.
 */
function releaseDocumentEntrySearchTexts(document: ReleaseDocument) {
  const originals = new Map<string, string>();
  const add = (text: string) => { originals.set(text.toLowerCase(), text); };
  function addPreset(value: unknown) {
    if (typeof value === 'string') add(value);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(addPreset);
  }
  for (const [, entry] of workshopAddedEntries(document.entries)) {
    add(workshopEntryLabel(entry));
    if (!isWorkshopEntityEntry(entry)) continue;
    const { worldbook } = entry.content;
    add(worldbook.comment);
    worldbook.keys.forEach(add);
    worldbook.secondary_keys.forEach(add);
  }
  for (const [, { target }] of replacementEntries(document)) {
    add(target.packageId);
    add(target.entryId);
  }
  for (const { displayName, values } of Object.values(document.openingPresets)) {
    add(displayName);
    addPreset(values.protagonist);
    addPreset(values.companions);
    if ('companion' in values) addPreset(values.companion);
    addPreset(values.opening?.kind === 'fixed' ? values.opening.text : values.opening?.scene);
  }
  return originals;
}

/** A well-formed locator that selects no page or detail of this release. */
export class InvalidReleaseBrowseRequest extends Error {
  constructor(options?: ErrorOptions) {
    super('The requested page or detail is outside this release', options);
    this.name = 'InvalidReleaseBrowseRequest';
  }
}

/** Ordinals restart in each signed ordering. Only read entries inside this page. */
function projectReleaseEntryRange<Item>(
  document: ReleaseDocument,
  offset: number,
  limit: number,
  project: (row: PublicReleaseEntry, entry: ReleaseDocumentEntry) => Item,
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
      if (!entry || isWorkshopReplacementEntry(entry)) throw new TypeError('Invalid ReleaseDocument entry ordering');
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

export function projectPublicReleaseEntries(document: ReleaseDocument): PublicReleaseEntry[] {
  return projectReleaseEntryRange(document, 0, RELEASE_DOCUMENT_MAX_ENTRIES, row => row).items;
}

function projectConsumerEntries(document: ReleaseDocument, offset: number) {
  return projectReleaseEntryRange(document, offset, CONSUMER_RELEASE_ENTRY_PAGE_ITEMS, (row, entry) => ({
    ...row, label: isWorkshopReplacementEntry(entry) ? entry.target.entryId : workshopEntryLabel(entry),
  }));
}

type Images = ReturnType<typeof releaseImageIndex>;

/** Only the legacy inventory exposes blob, path and content metadata. */
export function projectOrderedReleaseAssets(
  contentBaseUrl: string,
  document: ReleaseDocument,
): PublicReleaseAssetsV1['assets'] {
  const images = releaseImageIndex(contentBaseUrl, document);
  return images.ordered().map(([assetId, asset]) => ({
    assetId,
    label: asset.label,
    path: asset.path,
    blobId: asset.blobId,
    sha256: asset.sha256,
    mimeType: asset.mediaType,
    width: asset.width,
    height: asset.height,
    byteLength: asset.byteLength,
    url: images.url(asset),
  }));
}

function projectReleaseStyles(document: ReleaseDocument, offset: number) {
  const order = document.ordering.styleOrder;
  requirePageOffset(offset, order.length);
  const items = order.slice(offset, offset + CONSUMER_RELEASE_STYLE_PAGE_ITEMS).map((path, index) => {
    const source = document.styles[path];
    if (source === undefined) throw new TypeError('Invalid ReleaseDocument style ordering');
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
    throw new InvalidReleaseBrowseRequest();
  }
}

function projectTextPage(source: string, totalByteLength: number, offset: number) {
  requirePageOffset(offset, source.length);
  if (codeUnitCut(source, offset) !== offset) {
    throw new InvalidReleaseBrowseRequest();
  }
  const remaining = source.slice(offset);
  // encodeInto stops before a partial UTF-8 scalar and reports UTF-16 code units.
  const read = totalByteLength <= MAX_README_PREVIEW_BYTES
    ? remaining.length
    : utf8Encoder.encodeInto(remaining, new Uint8Array(MAX_README_PREVIEW_BYTES)).read;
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

function inventoryPage<Item>(offset: number, { items, totalCount }: { items: Item[]; totalCount: number }) {
  const end = offset + items.length;
  return { offset, items, totalCount, nextOffset: end < totalCount ? end : null };
}

/** Share a 1 MiB text budget across lists. Never split a name or a searchable value. */
function boundedTexts<Item>(items: readonly Item[], offset: number, select: (item: Item) => string) {
  let bytes = 0;
  const texts: string[] = [];
  for (let index = offset; index < items.length; index++) {
    const text = select(items[index]);
    bytes += utf8Encoder.encode(JSON.stringify(text)).byteLength + 1;
    if (texts.length && bytes > 1024 * 1024) break;
    texts.push(text);
  }
  return texts;
}

function projectConsumerReleaseEntryPage(document: ReleaseDocument, offset: number) {
  // Even one valid Regex name can occupy more than 190 KiB. A count
  // limit alone would let an inventory exceed the browser response budget.
  const { items, totalCount } = projectConsumerEntries(document, offset);
  const end = boundedTexts(items, 0, item => item.label).length;
  return inventoryPage(offset, { items: items.slice(0, end), totalCount });
}

function projectConsumerReleaseAssetPage(images: Images, offset: number) {
  const assets = images.ordered();
  requirePageOffset(offset, assets.length);
  const items = assets.slice(offset, offset + CONSUMER_RELEASE_ASSET_PAGE_ITEMS).map(([assetId, asset]) => ({
    assetId, label: asset.label, url: images.url(asset), width: asset.width, height: asset.height,
  }));
  return inventoryPage(offset, { items, totalCount: assets.length });
}

function projectConsumerReleaseStylePage(document: ReleaseDocument, offset: number) {
  return inventoryPage(offset, projectReleaseStyles(document, offset));
}

/** The public README partition has always allowed the complete, ordered image inventory. */
export function projectPublicReleaseReadme(contentBaseUrl: string, document: ReleaseDocument) {
  const { preview, previewTruncated } = previewOf(document);
  const images = releaseImageIndex(contentBaseUrl, document);
  return { preview, previewTruncated, allowedImageUrls: images.ordered().map(([, asset]) => images.url(asset)) };
}

function projectConsumerReleaseReadmePage(contentBaseUrl: string, document: ReleaseDocument, offset: number) {
  if (document.readme === null) {
    if (offset !== 0) throw new InvalidReleaseBrowseRequest();
    return { page: null, allowedImageUrls: [] };
  }
  const page = projectTextPage(document.readme, readmeBytes(document), offset);
  const images = releaseImageIndex(contentBaseUrl, document);
  const preview = parts(document).preview;
  const destinations = preview?.preview === page.source ? preview.imageUrls : markdownImageUrls(page.source);
  return { page, allowedImageUrls: destinations.filter(images.lookup) };
}

/** Runtime and preset IDs can coincide. Only the selected namespace supplies the body. */
function projectConsumerReleaseEntryDetail(
  contentBaseUrl: string,
  document: ReleaseDocument,
  { entryId, collection }: Extract<ConsumerReleaseContentViewV1, { kind: 'entry-detail' }>,
  availability: ReleaseBrowseIdentity['availability'],
): ConsumerReleaseEntryDetail | null {
  if (collection === 'opening-presets') {
    const preset = document.openingPresets[entryId];
    if (!preset) throw new InvalidReleaseBrowseRequest();
    return { entryId, presentation: 'opening-preset', preset };
  }
  const entry = document.entries[entryId];
  if (!entry) throw new InvalidReleaseBrowseRequest();
  if (!isWorkshopEntityAddition(entry)) {
    return { entryId, presentation: 'entry', entry };
  }
  // Available entities belong to the embed and its authorized preview route.
  if (availability !== 'yanked') return null;
  return {
    presentation: 'modal',
    asset: projectWorkshopModalAsset(contentBaseUrl, document, entry, entryId),
  };
}

function projectConsumerReleaseStyleDetail(document: ReleaseDocument, path: string) {
  const css = document.styles[path];
  if (css === undefined) throw new InvalidReleaseBrowseRequest();
  return { path, css };
}

/** No relations or install fields: the page's Index projection already supplies them. */
function projectConsumerReleaseContent(images: Images, document: ReleaseDocument): ConsumerReleaseContentV1 {
  const { preview, previewTruncated, imageUrls } = previewOf(document);
  return {
    readme: {
      preview,
      totalByteLength: readmeBytes(document),
      truncated: previewTruncated,
      allowedImageUrls: imageUrls.filter(images.lookup),
    },
    entries: projectConsumerReleaseEntryPage(document, 0),
    assets: projectConsumerReleaseAssetPage(images, 0),
    styles: projectConsumerReleaseStylePage(document, 0),
    openingPresets: document.ordering.openingPresetOrder.map((entryId) => {
      const { displayName, scope } = document.openingPresets[entryId]!;
      return { entryId, displayName, scope };
    }),
  };
}

// Only multi-page searches keep an index. Keep original string references
// with their verified release, never a second copy of the normalized text.
function searchPage(document: ReleaseDocument, offset: number) {
  const cached = parts(document);
  const distinct = cached.search ?? releaseDocumentEntrySearchTexts(document);
  const all = distinct instanceof Map ? [...distinct.keys()] : distinct;
  requirePageOffset(offset, all.length);
  const texts = boundedTexts(all, offset, text => cached.search ? text.toLowerCase() : text);
  const end = offset + texts.length;
  if (distinct instanceof Map && end < all.length) cached.search = [...distinct.values()];
  return { offset, texts, nextOffset: end < all.length ? end : null };
}

function projectView(
  contentBaseUrl: string, document: ReleaseDocument,
  availability: ReleaseBrowseIdentity['availability'], request: ConsumerReleaseContentViewV1,
): ReleaseBrowseView | null {
  const { kind } = request;
  switch (kind) {
    case 'overview': return { kind, projection: projectConsumerReleaseContent(releaseImageIndex(contentBaseUrl, document), document) };
    case 'entries': return { kind, projection: projectConsumerReleaseEntryPage(document, request.offset) };
    case 'assets': return { kind, projection: projectConsumerReleaseAssetPage(releaseImageIndex(contentBaseUrl, document), request.offset) };
    case 'styles': return { kind, projection: projectConsumerReleaseStylePage(document, request.offset) };
    case 'readme': return { kind, projection: projectConsumerReleaseReadmePage(contentBaseUrl, document, request.offset) };
    case 'entry-detail': {
      const projection = projectConsumerReleaseEntryDetail(contentBaseUrl, document, request, availability);
      return projection && { kind, projection };
    }
    case 'style-detail': return { kind, projection: projectConsumerReleaseStyleDetail(document, request.path) };
    case 'search': return { kind, projection: searchPage(document, request.offset) };
  }
}

/** One validated envelope for a first render or an exact HTTP read. */
export function projectReleaseBrowse(
  { contentBaseUrl, document, release }: Readonly<{
    contentBaseUrl: string;
    document: ReleaseDocument;
    release: Parameters<typeof releaseBrowseIdentity>[1];
  }>,
  request: ConsumerReleaseContentViewV1,
) {
  const view = projectView(contentBaseUrl, document, release.availability, request);
  return view && releaseBrowseCodec.encode({ ...releaseBrowseIdentity(document.package.id, release), view });
}
