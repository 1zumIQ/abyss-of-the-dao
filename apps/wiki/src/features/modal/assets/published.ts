import 'server-only';

import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import { builtinWikiDatasetId, wikiResourceRevisionSchema } from '@daoyuan/content/wiki-dataset';
import {
  createPinnedCatalogSource,
  WikiDatasetNotListedError,
  type PinnedWikiCatalog,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';

import {
  publishedModalCharacterAssetPath,
  publishedModalLinksAssetPath,
  type ModalCharacterAssetRouteResolution,
} from '@/features/modal/assets/contracts';
import {
  createVersionAliases,
  loadModalCatalogIndexes,
  projectModalCharacterAsset,
  projectModalLinksAsset,
  requireModalVersionIndex,
  resolveModalCharacterAvailability,
  toModalAssetReference,
} from '@/features/modal/assets/projection';
import { createWikiCatalogProjectionResponse } from '@/shared/catalog/projection-resource';

/**
 * Modal assets of the published Datasets. A page resolves its route against
 * the request's pinned catalog and references assets whose URLs carry the
 * revision they are projected from: a character asset depends on every
 * listed Dataset, so it pins the catalog; a links asset depends on one
 * version, so it pins that Dataset's manifest. Each URL also carries its body
 * digest, so the response is immutable.
 */

export type PublishedModalAssetContext = Readonly<{
  reader: WikiDatasetReader;
  assetOrigin: string | null;
}>;

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
});

function unavailable(status: 404 | 410): Response {
  return new Response(null, { status, headers: NO_STORE_HEADERS });
}

function catalogModal(catalog: PinnedWikiCatalog) {
  const source = createPinnedCatalogSource(catalog);
  return { source, indexes: loadModalCatalogIndexes(source) };
}

/** A character route of the request's pinned catalog, with pinned asset references. */
export async function resolvePublishedModalCharacterAsset(
  { reader, assetOrigin }: PublishedModalAssetContext,
  version: VersionKey,
  rawName: string,
): Promise<ModalCharacterAssetRouteResolution | null> {
  const name = decodeCharacterRouteName(rawName).trim();
  if (!name) return null;
  const catalog = await reader.catalog();
  const { source, indexes: loadingIndexes } = catalogModal(catalog);
  const indexes = await loadingIndexes;
  const index = requireModalVersionIndex(indexes, version);
  const aliases = createVersionAliases(index.characters);
  const entry = index.characters.find((character) => character.name === name)
    ?? (Object.hasOwn(aliases, name)
      ? index.characters.find((character) => character.name === aliases[name])
      : undefined);

  if (entry) {
    const dataset = await catalog.dataset(builtinWikiDatasetId(version));
    if (dataset === null) throw new WikiDatasetNotListedError(builtinWikiDatasetId(version));
    const [character, links] = await Promise.all([
      projectModalCharacterAsset(source, indexes, version, entry.id, entry.name, assetOrigin),
      projectModalLinksAsset(createPinnedCatalogSource(dataset), version),
    ]);
    return {
      kind: 'found',
      version,
      canonicalName: entry.name,
      matchedBy: entry.name === name ? 'name' : 'alias',
      characterAsset: toModalAssetReference(
        publishedModalCharacterAssetPath(catalog.revision, version, entry.id, character.revision),
        character,
      ),
      linksAsset: toModalAssetReference(
        publishedModalLinksAssetPath(dataset.manifestRevision, version, links.revision),
        links,
      ),
    };
  }

  const availability = resolveModalCharacterAvailability(indexes, name);
  return availability ? {
    kind: 'missing-in-version',
    version,
    canonicalName: availability.canonicalName,
    matchedBy: availability.canonicalName === name ? 'name' : 'alias',
    versionsWithCharacter: availability.versions,
  } : null;
}

/** Every canonical character name in every published version, as the generated manifest lists them. */
export async function getAllPublishedModalCharacterAssetParams(
  { reader }: Pick<PublishedModalAssetContext, 'reader'>,
): Promise<Array<{ version: VersionKey; name: string }>> {
  const indexes = await catalogModal(await reader.catalog()).indexes;
  const routeNames = Array.from(new Set(Array.from(indexes.values()).flatMap((index) => (
    index.characters.flatMap((entry) => [entry.name, ...entry.aliases])
  )))).sort();
  const canonicalNames = routeNames.filter((name) => (
    resolveModalCharacterAvailability(indexes, name)?.canonicalName === name
  ));
  return Array.from(indexes.keys()).flatMap((version) => (
    canonicalNames.map((name) => ({ version, name }))
  ));
}

const CHARACTER_ASSET = /^(0|[1-9][0-9]{0,8})\.([a-f0-9]{64})\.json$/u;
const LINKS_ASSET = /^(v\d+)\.([a-f0-9]{64})\.json$/u;

function parsePin(value: unknown): string | null {
  const parsed = wikiResourceRevisionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * `/api/v1/catalog/modal/characters/<catalogRevision>/<version>/<id>.<digest>.json`:
 * the character asset rebuilt from that catalog alone.
 */
export async function getPublishedModalCharacterAssetResponse(
  { reader, assetOrigin }: PublishedModalAssetContext,
  params: Readonly<{ catalog: string; version: string; asset: string }>,
): Promise<Response> {
  const catalogRevision = parsePin(params.catalog);
  const version = normalizeVersionKey(params.version);
  const asset = CHARACTER_ASSET.exec(params.asset);
  if (catalogRevision === null || !version || !asset) return unavailable(404);
  const characterId = Number(asset[1]);

  const catalog = await reader.catalogAt(catalogRevision);
  if (catalog === null) return unavailable(410);
  if (!catalog.datasets.some(({ datasetId }) => datasetId === builtinWikiDatasetId(version))) {
    return unavailable(404);
  }
  const { source, indexes: loadingIndexes } = catalogModal(catalog);
  let indexes: Awaited<typeof loadingIndexes>;
  try {
    indexes = await loadingIndexes;
  } catch (error) {
    // A catalog without every published version never produced a Modal reference.
    if (error instanceof WikiDatasetNotListedError) return unavailable(404);
    throw error;
  }
  const entry = requireModalVersionIndex(indexes, version).characters.find(({ id }) => id === characterId);
  if (!entry) return unavailable(404);

  const resource = await projectModalCharacterAsset(source, indexes, version, entry.id, entry.name, assetOrigin);
  if (resource.revision !== `sha256:${asset[2]}`) return unavailable(404);
  return createWikiCatalogProjectionResponse(resource);
}

/**
 * `/api/v1/catalog/modal/links/<manifestRevision>/<version>.<digest>.json`:
 * the links asset rebuilt from that Dataset manifest alone.
 */
export async function getPublishedModalLinksAssetResponse(
  { reader }: Pick<PublishedModalAssetContext, 'reader'>,
  params: Readonly<{ manifest: string; asset: string }>,
): Promise<Response> {
  const manifestRevision = parsePin(params.manifest);
  const asset = LINKS_ASSET.exec(params.asset);
  const version = asset ? normalizeVersionKey(asset[1]) : undefined;
  if (manifestRevision === null || !asset || !version) return unavailable(404);

  const dataset = await reader.datasetAt(manifestRevision);
  if (dataset === null) return unavailable(410);
  if (dataset.datasetId !== builtinWikiDatasetId(version)) return unavailable(404);

  const resource = await projectModalLinksAsset(createPinnedCatalogSource(dataset), version);
  if (resource.revision !== `sha256:${asset[2]}`) return unavailable(404);
  return createWikiCatalogProjectionResponse(resource);
}
