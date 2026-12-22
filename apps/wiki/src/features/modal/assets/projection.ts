import 'server-only';

import { characterNavigationEntry } from '@daoyuan/content/character/domain';
import { loreIndexEntry } from '@daoyuan/content/lore/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { DatasetIndex } from '@daoyuan/data/artifacts';
import type { CatalogSource } from '@daoyuan/data/server/catalog';

import { resolveCharacterAvailability, type PublishedDatasetIndexes } from '@/shared/catalog/character-availability';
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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * The Modal projections of one catalog: a character asset with the versions
 * that have the character, and a version's links asset, derived from the
 * catalog source of a published catalog or Dataset.
 */

export function requireModalVersionIndex(
  indexes: PublishedDatasetIndexes,
  version: VersionKey,
): DatasetIndex {
  const index = indexes.get(version);
  if (!index) throw new Error(`Missing modal Catalog index for ${version}`);
  return index;
}

/** A version's character asset; images are projected through the given asset origin. */
export function projectModalCharacterAsset(
  source: Pick<CatalogSource, 'loadDatasetCharacter'>,
  indexes: PublishedDatasetIndexes,
  version: VersionKey,
  characterId: number,
  canonicalName: string,
  assetOrigin: string | null,
): Promise<WikiCatalogProjectionResource<ModalCharacterAssetData>> {
  return runPromise(Effect.gen(function* () {
    const file = yield* portStep(() => source.loadDatasetCharacter(version, characterId));
    const availability = resolveCharacterAvailability(indexes, canonicalName, characterId);
    if (!availability || !availability.versions.includes(version)) {
      return yield* Effect.fail(new Error(`Missing modal character availability for ${canonicalName}`));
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
  }));
}

/** A version's navigation and Lore link targets. */
export function projectModalLinksAsset(
  source: Pick<CatalogSource, 'loadDatasetIndex' | 'loadLoreIndex'>,
  version: VersionKey,
): Promise<WikiCatalogProjectionResource<ModalLinksAssetData>> {
  return runPromise(Effect.gen(function* () {
    const [index, loreIndex] = yield* Effect.all([
      portStep(() => source.loadDatasetIndex(version)),
      portStep(() => source.loadLoreIndex(version)),
    ], { concurrency: 'unbounded' });

    return createWikiCatalogProjectionResource(modalLinksAssetCodec, {
      sourceVersion: version,
      charactersForNavigation: index.characters.map(characterNavigationEntry),
      loreEntriesForLinks: loreIndex.entries.map(loreIndexEntry),
    });
  }));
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
