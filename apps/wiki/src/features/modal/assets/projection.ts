import 'server-only';

import type { CharacterNavigationEntry } from '@daoyuan/content/character/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { DatasetIndex } from '@daoyuan/data/artifacts';
import type { CatalogSource } from '@daoyuan/data/server/catalog';

import { projectManagedImagesToAssetOrigin } from '../../../shared/catalog/image-origin';
import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
  type ModalCharacterAssetData,
  type ModalLinksAssetData,
  type WikiCatalogAssetReference,
} from '@/features/modal/assets/contracts';
import {
  createWikiCatalogProjectionResource,
  type WikiCatalogProjectionResource,
} from '@/shared/catalog/projection-resource';

/**
 * The Modal projections of one catalog: a character asset with the versions
 * that have the character, and a version's links asset. Build-time assets and
 * published Datasets derive the same bodies from their own catalog source.
 */

export type PublishedDatasetIndex = DatasetIndex & { sourceVersion: VersionKey };

/**
 * The dataset index of every published version, read from one catalog, in
 * registration order. A version the catalog does not publish has no index,
 * so availability never names it.
 */
export type ModalCatalogIndexes = ReadonlyMap<VersionKey, PublishedDatasetIndex>;

export async function loadModalCatalogIndexes(
  source: Pick<CatalogSource, 'loadDatasetIndex'>,
  versions: readonly VersionKey[],
): Promise<ModalCatalogIndexes> {
  return new Map(await Promise.all(versions.map(async (version) => {
    const index = await source.loadDatasetIndex(version);
    if (index.sourceVersion !== version) {
      throw new Error(`Modal Catalog index identity mismatch for ${version}`);
    }
    return [version, { ...index, sourceVersion: version }] as const;
  })));
}

export function requireModalVersionIndex(
  indexes: ModalCatalogIndexes,
  version: VersionKey,
): PublishedDatasetIndex {
  const index = indexes.get(version);
  if (!index) throw new Error(`Missing modal Catalog index for ${version}`);
  return index;
}

function findModalCharacterIndexEntry(index: DatasetIndex, name: string) {
  return index.characters.find((character) => (
    character.name === name || character.aliases.includes(name)
  ));
}

/**
 * The canonical name of a character name or alias and the versions where it
 * names that character. Versions are joined by the character's permanent ID,
 * the one identity builtin characters share across Datasets; a version that
 * gives the name or alias to a different character is not one of them.
 */
export function resolveModalCharacterAvailability(indexes: ModalCatalogIndexes, name: string) {
  const matches = Array.from(indexes).flatMap(([version, index]) => {
    const entry = findModalCharacterIndexEntry(index, name);
    return entry ? [{ version, entry }] : [];
  });
  const canonical = (matches.find(({ entry }) => entry.name === name) ?? matches[0])?.entry;
  if (!canonical) return null;
  const same = matches.filter(({ entry }) => entry.id === canonical.id);
  const latest = same.at(-1);

  return {
    canonicalName: canonical.name,
    versions: same.map(({ version }) => version),
    /**
     * The aliases the latest version that has the character routes to it,
     * as its alias map (createVersionAliases) has them: no alias that names
     * another character, in the generated manifest's sorted order.
     */
    aliases: latest ? versionAliasesOf(indexes.get(latest.version)!, latest.entry) : [],
  };
}

function versionAliasesOf(index: DatasetIndex, entry: ModalAliasSource): string[] {
  const canonicalNames = new Set(index.characters.map((character) => character.name));
  return [...new Set(entry.aliases.filter((alias) => !canonicalNames.has(alias)))].sort();
}

type ModalAliasSource = Pick<DatasetIndex['characters'][number], 'aliases' | 'name'>;

export function createVersionAliases(
  characters: readonly ModalAliasSource[],
): Record<string, string> {
  const canonicalNames = new Set(characters.map((entry) => entry.name));
  const aliases = new Map<string, string>();
  for (const entry of characters) {
    for (const alias of entry.aliases) {
      if (canonicalNames.has(alias)) continue;
      const existing = aliases.get(alias);
      if (existing && existing !== entry.name) {
        throw new Error(`Ambiguous modal character alias ${alias}`);
      }
      aliases.set(alias, entry.name);
    }
  }
  return Object.fromEntries(aliases);
}

/** A version's character asset; images are projected through the given asset origin. */
export async function projectModalCharacterAsset(
  source: Pick<CatalogSource, 'loadDatasetCharacter'>,
  indexes: ModalCatalogIndexes,
  version: VersionKey,
  characterId: number,
  canonicalName: string,
  assetOrigin: string | null,
): Promise<WikiCatalogProjectionResource<ModalCharacterAssetData>> {
  const file = await source.loadDatasetCharacter(version, characterId);
  const availability = resolveModalCharacterAvailability(indexes, canonicalName);
  if (!availability || !availability.versions.includes(version)) {
    throw new Error(`Missing modal character availability for ${canonicalName}`);
  }

  return createWikiCatalogProjectionResource(modalCharacterAssetCodec, {
    type: 'wiki',
    sourceVersion: version,
    character: {
      ...file.character,
      images: projectManagedImagesToAssetOrigin(file.character.images, assetOrigin),
    },
    versionsWithCharacter: availability.versions,
  });
}

/** A version's navigation and Lore link targets. */
export async function projectModalLinksAsset(
  source: Pick<CatalogSource, 'loadDatasetIndex' | 'loadLoreIndex'>,
  version: VersionKey,
): Promise<WikiCatalogProjectionResource<ModalLinksAssetData>> {
  const [index, loreIndex] = await Promise.all([
    source.loadDatasetIndex(version),
    source.loadLoreIndex(version),
  ]);

  return createWikiCatalogProjectionResource(modalLinksAssetCodec, {
    sourceVersion: version,
    charactersForNavigation: index.characters.map<CharacterNavigationEntry>((entry) => ({
      id: entry.id,
      name: entry.name,
      aliases: [...entry.aliases],
    })),
    loreEntriesForLinks: loreIndex.entries.map((entry) => ({
      id: entry.id,
      category: entry.category,
      title: entry.title,
      keys: [...entry.keys],
    })),
  });
}

export function toModalAssetReference(
  pathname: string,
  resource: WikiCatalogProjectionResource<ModalCharacterAssetData | ModalLinksAssetData>,
): WikiCatalogAssetReference {
  return {
    pathname,
    identity: {
      sourceVersion: resource.envelope.data.sourceVersion,
      revision: resource.revision,
    },
  };
}
