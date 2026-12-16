import 'server-only';

import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/content/versioning';
import { wikiResourceRevisionSchema } from '@daoyuan/content/wiki-dataset';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import {
  createPinnedCatalogSource,
  WikiDatasetNotListedError,
  type PinnedWikiCatalog,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';

import { listedVersionKeys } from '@/platform/catalog/listed-versions';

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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * Modal assets of the published Datasets. A page resolves its route against
 * the request's pinned catalog and references assets whose URLs carry their
 * body digest, so each response is immutable. A links asset depends on one
 * version, so its URL also pins that Dataset's manifest. A character asset
 * depends on every listed builtin Dataset, which Workshop publications never
 * change, so its URL names no catalog: the route rebuilds it from the current
 * catalog and serves it only when the digest still matches. A page that
 * references it therefore stays usable across every catalog that leaves the
 * character's projection as it was, however long it is stored, and a builtin
 * change that alters the projection, which refreshes every stored page, makes
 * the old URL `410`. Earlier deployments' pages name a catalog revision
 * instead, which the legacy route still rebuilds from that catalog alone.
 */

export type PublishedModalAssetContext = Readonly<{
  reader: WikiDatasetReader;
  assetOrigin: string | null;
}>;

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
});

// A URL's bytes never change, but they stop being published: a builtin
// change supersedes a digest, and retention removes an old catalog pin. Keep a
// shorter shared lifetime so the edge stops answering for them too.
const MODAL_ASSET_CACHE_HEADERS = { 'CDN-Cache-Control': 'public, max-age=86400' };

function unavailable(status: 404 | 410): Response {
  return new Response(null, { status, headers: NO_STORE_HEADERS });
}

/** The Modal projections of one catalog, over the versions it publishes. */
function catalogModal(catalog: PinnedWikiCatalog) {
  const source = createPinnedCatalogSource(catalog);
  return { source, indexes: loadModalCatalogIndexes(source, listedVersionKeys(catalog)) };
}

/** A character route of the request's pinned catalog, with pinned asset references. */
export function resolvePublishedModalCharacterAsset(
  { reader, assetOrigin }: PublishedModalAssetContext,
  version: VersionKey,
  rawName: string,
): Promise<ModalCharacterAssetRouteResolution | null> {
  return runPromise(Effect.gen(function* () {
    const name = decodeCharacterRouteName(rawName).trim();
    if (!name) return null;
    const catalog = yield* portStep(() => reader.catalog());
    const { source, indexes: loadingIndexes } = catalogModal(catalog);
    const indexes = yield* portStep(() => loadingIndexes);
    const index = indexes.get(version);
    // The version route already required a published version; this catalog is the same pin.
    if (index === undefined) return yield* Effect.fail(new WikiDatasetNotListedError(builtinWikiDatasetId(version)));
    const aliases = createVersionAliases(index.characters);
    const entry = index.characters.find((character) => character.name === name)
      ?? (Object.hasOwn(aliases, name)
        ? index.characters.find((character) => character.name === aliases[name])
        : undefined);

    if (entry) {
      const dataset = yield* portStep(() => catalog.dataset(builtinWikiDatasetId(version)));
      if (dataset === null) return yield* Effect.fail(new WikiDatasetNotListedError(builtinWikiDatasetId(version)));
      const [character, links] = yield* Effect.all([
        portStep(() => projectModalCharacterAsset(source, indexes, version, entry.id, entry.name, assetOrigin)),
        portStep(() => projectModalLinksAsset(createPinnedCatalogSource(dataset), version)),
      ], { concurrency: 'unbounded' });
      return {
        kind: 'found',
        version,
        canonicalName: entry.name,
        matchedBy: entry.name === name ? 'name' : 'alias',
        characterAsset: toModalAssetReference(
          publishedModalCharacterAssetPath(version, entry.id, character.revision),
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
      aliases: availability.aliases,
    } : null;
  }));
}

const CHARACTER_ASSET = /^(0|[1-9][0-9]{0,8})\.([a-f0-9]{64})\.json$/u;
const LINKS_ASSET = /^(v\d+)\.([a-f0-9]{64})\.json$/u;

function parsePin(value: unknown): string | null {
  const parsed = wikiResourceRevisionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * `/api/v1/catalog/modal/builtin-characters/<version>/<id>.<digest>.json`:
 * the character asset rebuilt from the current catalog, while its bytes still
 * hash to the digest. A version the catalog no longer lists, a character it no
 * longer has and a projection that changed are all gone (`410`): the URL was
 * issued, but nothing current answers it.
 */
export function getPublishedModalCharacterAssetResponse(
  { reader, assetOrigin }: PublishedModalAssetContext,
  params: Readonly<{ version: string; asset: string }>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const version = normalizeVersionKey(params.version);
    const asset = CHARACTER_ASSET.exec(params.asset);
    if (!version || !asset) return unavailable(404);
    const catalog = yield* portStep(() => reader.catalog());
    return yield* characterAssetResponse(catalog, version, Number(asset[1]), asset[2]!, assetOrigin, 410);
  }));
}

/**
 * `/api/v1/catalog/modal/characters/<catalogRevision>/<version>/<id>.<digest>.json`:
 * the character asset rebuilt from that catalog alone, which pages of earlier
 * deployments reference.
 */
export function getPinnedModalCharacterAssetResponse(
  { reader, assetOrigin }: PublishedModalAssetContext,
  params: Readonly<{ catalog: string; version: string; asset: string }>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const catalogRevision = parsePin(params.catalog);
    const version = normalizeVersionKey(params.version);
    const asset = CHARACTER_ASSET.exec(params.asset);
    if (catalogRevision === null || !version || !asset) return unavailable(404);

    const catalog = yield* portStep(() => reader.catalogAt(catalogRevision));
    if (catalog === null) return unavailable(410);
    return yield* characterAssetResponse(catalog, version, Number(asset[1]), asset[2]!, assetOrigin, 404);
  }));
}

/** The character asset of one catalog, or `missing` when that catalog does not project these bytes. */
const characterAssetResponse = Effect.fn('wiki.modal-asset.character')(function* (
  catalog: PinnedWikiCatalog,
  version: VersionKey,
  characterId: number,
  digest: string,
  assetOrigin: string | null,
  missing: 404 | 410,
) {
  if (!catalog.datasets.some(({ datasetId }) => datasetId === builtinWikiDatasetId(version))) {
    return unavailable(missing);
  }
  const { source, indexes: loadingIndexes } = catalogModal(catalog);
  const indexes = yield* portStep(() => loadingIndexes);
  const entry = requireModalVersionIndex(indexes, version).characters.find(({ id }) => id === characterId);
  if (!entry) return unavailable(missing);

  const resource = yield* portStep(() => projectModalCharacterAsset(source, indexes, version, entry.id, entry.name, assetOrigin));
  if (resource.revision !== `sha256:${digest}`) return unavailable(missing);
  return createWikiCatalogProjectionResponse(resource, MODAL_ASSET_CACHE_HEADERS);
});

/**
 * `/api/v1/catalog/modal/links/<manifestRevision>/<version>.<digest>.json`:
 * the links asset rebuilt from that Dataset manifest alone.
 */
export function getPublishedModalLinksAssetResponse(
  { reader }: Pick<PublishedModalAssetContext, 'reader'>,
  params: Readonly<{ manifest: string; asset: string }>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const manifestRevision = parsePin(params.manifest);
    const asset = LINKS_ASSET.exec(params.asset);
    const version = asset ? normalizeVersionKey(asset[1]) : undefined;
    if (manifestRevision === null || !asset || !version) return unavailable(404);

    const dataset = yield* portStep(() => reader.datasetAt(manifestRevision));
    if (dataset === null) return unavailable(410);
    if (dataset.datasetId !== builtinWikiDatasetId(version)) return unavailable(404);

    const resource = yield* portStep(() => projectModalLinksAsset(createPinnedCatalogSource(dataset), version));
    if (resource.revision !== `sha256:${asset[2]}`) return unavailable(404);
    return createWikiCatalogProjectionResponse(resource, MODAL_ASSET_CACHE_HEADERS);
  }));
}
