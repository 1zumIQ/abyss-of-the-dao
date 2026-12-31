import 'server-only';

import { isCanonicalRouteName, characterPath } from '@daoyuan/content/character/routes';
import { FORTUNE_CATEGORIES } from '@daoyuan/content/fortune/domain';
import {
  isCanonicalLoreCategory,
  isCanonicalLoreEntrySlug,
  loreCategoryPath,
  loreEntryPath,
} from '@daoyuan/content/lore/routes';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { createPinnedCatalogSource, type PinnedWikiDataset } from '@daoyuan/data/dataset-reader';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  createMarkdownDocumentResponse,
  prepareMarkdownEdition,
  renderCharacterDirectory,
  renderCharacterMarkdown,
  renderFortuneCategory,
  renderFortuneDirectory,
  renderLoreCategoryDirectory,
  renderLoreDirectory,
  renderLoreMarkdown,
  renderSiteDirectory,
  renderVersionDirectory,
  renderWorkshopDirectory,
  renderWorkshopEntryMarkdown,
} from '@daoyuan/publishing/markdown';
import { markdownPath } from '@daoyuan/publishing/paths';
import * as Effect from 'effect/Effect';
import { notFound, redirect } from 'next/navigation';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { workshopEntryView } from '@/features/workshop-dataset/projection';
import {
  loadPublishedVersionKeys,
  wikiCatalog,
  wikiCatalogSource,
  wikiPublishedVersions,
  wikiWorkshopDatasets,
} from '@/platform/catalog';
import { resolveLoreCategory } from '@/shared/catalog/lore-reads';

import { resolveMetadataBaseUrl } from './site-url';

type RouteContext<Params> = Readonly<{ params: Promise<Params> }>;
type MarkdownDocument = Parameters<typeof createMarkdownDocumentResponse>[0];

/**
 * A Markdown document's handler: closed while agent-friendly publishing is
 * off, and a 404 where the renderer finds nothing. A route handler's thrown
 * 404 is never stored; unusable published bytes fail it.
 */
function documentRoute<Params>(
  render: (params: Params) => Effect.Effect<MarkdownDocument | null, unknown>,
): (request: Request, context: RouteContext<Params>) => Promise<Response> {
  return (_request, { params }) => runPromise(Effect.gen(function* () {
    if (!isAgentFriendlyEnabled(process.env)) notFound();
    return createMarkdownDocumentResponse((yield* render(yield* portStep(() => params))) ?? notFound());
  }));
}

/** A document of one published edition. */
function versionRoute<Params extends { version: string }>(
  render: (version: VersionKey, params: Params, dataset: PinnedWikiDataset) => Effect.Effect<MarkdownDocument | null, unknown>,
) {
  return documentRoute((params: Params) => Effect.flatMap(
    portStep(() => wikiPublishedVersions.requireDataset(params.version)),
    ({ version, dataset }) => render(version, params, dataset),
  ));
}

/** An edition directory that its indexes alone render. */
function versionDirectoryRoute(render: typeof renderVersionDirectory) {
  return versionRoute((version) => portStep(() => render({
    siteUrl: resolveMetadataBaseUrl(),
    catalog: wikiCatalogSource,
    version,
  })));
}

/** The catalog's Workshop indexes; the Worker entry decides whether a request may read them. */
const workshopIndexes = Effect.fn('wiki.markdown.workshop-indexes')(function* () {
  const [characters, lore] = yield* Effect.all([
    portStep(() => wikiWorkshopDatasets.findIndex('character')),
    portStep(() => wikiWorkshopDatasets.findIndex('lore')),
  ], { concurrency: 'unbounded' });
  return { characters, lore };
});

/** What the discovery documents list: every published version, newest first, and the Workshop indexes unless left out. */
export const discoverySources = Effect.fn('wiki.markdown.discovery-sources')(function* (includeWorkshop: boolean) {
  return {
    versions: [...(yield* portStep(() => loadPublishedVersionKeys()))].reverse(),
    workshop: includeWorkshop ? yield* workshopIndexes() : { characters: null, lore: null },
  };
});

/** `/md`, with community content or in the builtin-only variant. */
export const siteDirectoryRoute = (includeWorkshop: boolean) => documentRoute(() => Effect.gen(function* () {
  const { versions, workshop } = yield* discoverySources(includeWorkshop);
  const currentVersion = yield* portStep(() => wikiPublishedVersions.landing(undefined));
  return yield* portStep(() => renderSiteDirectory({
    siteUrl: resolveMetadataBaseUrl(),
    catalog: wikiCatalogSource,
    versions,
    currentVersion,
    workshop,
  }));
}));

export const versionIndexRoute = versionDirectoryRoute(renderVersionDirectory);
export const characterDirectoryRoute = versionDirectoryRoute(renderCharacterDirectory);
export const loreDirectoryRoute = versionDirectoryRoute(renderLoreDirectory);
export const fortuneDirectoryRoute = versionDirectoryRoute(renderFortuneDirectory);

export const loreCategoryRoute = versionRoute((version, params: { version: string; category: string }) => Effect.gen(function* () {
  const category = resolveLoreCategory(params.category);
  if (category === null) return null;
  const { groups } = yield* portStep(() => wikiCatalog.getLoreIndexData(version));
  const entries = groups.find((group) => group.category === category)?.entries;
  if (entries === undefined) return null;
  if (!isCanonicalLoreCategory(params.category, category)) redirect(markdownPath(loreCategoryPath(version, category)));
  return renderLoreCategoryDirectory({ siteUrl: resolveMetadataBaseUrl(), version, category, entries });
}));

export const fortuneCategoryRoute = versionRoute((version, params: { version: string; category: string }) => Effect.gen(function* () {
  const category = FORTUNE_CATEGORIES.find(({ id }) => id === params.category)?.id;
  return category === undefined ? null : yield* portStep(() => renderFortuneCategory({
    siteUrl: resolveMetadataBaseUrl(),
    catalog: wikiCatalogSource,
    version,
    category,
  }));
}));

function markdownEdition(version: VersionKey, dataset: PinnedWikiDataset) {
  return portStep(() => prepareMarkdownEdition({
    siteUrl: resolveMetadataBaseUrl(),
    version,
    catalog: createPinnedCatalogSource(dataset),
    manifestRevision: dataset.manifestRevision,
  }));
}

export const characterRoute = versionRoute((version, { name }: { version: string; name: string }, dataset) => Effect.gen(function* () {
  const character = yield* portStep(() => wikiCatalog.findDatasetCharacterByName(version, name));
  if (!character) return null;
  if (!isCanonicalRouteName(name, character.name)) redirect(markdownPath(characterPath(version, character.name)));

  const edition = yield* markdownEdition(version, dataset);
  return yield* portStep(() => renderCharacterMarkdown({
    ...edition,
    character,
    canonicalName: character.name,
  }));
}));

export const loreEntryRoute = versionRoute((version, params: { version: string; category: string; entry: string }, dataset) => Effect.gen(function* () {
  const [loreData, edition] = yield* Effect.all([
    portStep(() => wikiCatalog.getLoreEntryData(version, params.category, params.entry)),
    markdownEdition(version, dataset),
  ], { concurrency: 'unbounded' });
  if (!loreData) return null;
  if (!isCanonicalLoreCategory(params.category, loreData.category) || !isCanonicalLoreEntrySlug(params.entry, loreData.entry)) {
    redirect(markdownPath(loreEntryPath(version, loreData.entry)));
  }
  return yield* portStep(() => renderLoreMarkdown({ ...edition, entry: loreData.entry }));
}));

/** `/md/vws`, or one kind's directory below it. */
export const workshopDirectoryRoute = (kind?: WikiEntryKind) => documentRoute(() => Effect.map(
  workshopIndexes(),
  (workshop) => renderWorkshopDirectory({ siteUrl: resolveMetadataBaseUrl(), workshop, kind }),
));

/**
 * A Workshop entry has one canonical address, so it never redirects. The
 * entry read answers 404 for a segment that is no entry UUID and for an entry
 * the catalog does not publish as this kind.
 */
export const workshopEntryRoute = (kind: WikiEntryKind) => documentRoute(({ entryId }: { entryId: string }) => Effect.map(
  portStep(() => wikiWorkshopDatasets.requireEntry(entryId, kind)),
  (entry) => renderWorkshopEntryMarkdown({ siteUrl: resolveMetadataBaseUrl(), ...workshopEntryView(entry) }),
));
