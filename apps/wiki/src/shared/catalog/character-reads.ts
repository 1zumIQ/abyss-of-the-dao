import 'server-only';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { projectDatasetGalleryCharacter, type DatasetGalleryCharacter } from '@daoyuan/data/artifacts';
import type { VersionKey } from '@daoyuan/content/versioning';
import { loadPublishedDatasetIndexes, resolveCharacterAvailability } from './character-availability';
import {
  findCharacterByName,
  loadCharacterDataset,
  loadCharacterTermSummary,
  type CatalogSource,
} from '@daoyuan/data/server/catalog';
import {
  characterNavigationEntry,
  type CharacterNavigationEntry,
} from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { decodeCharacterRouteName } from '@daoyuan/content/character/routes';
import { projectAssetUrl, projectManagedImagesToAssetOrigin } from './image-origin';

export type CharacterRouteContext = {
  character: CharacterRecord;
  versionsWithCharacter: VersionKey[];
  charactersForNavigation: CharacterNavigationEntry[];
};

/** Character reads that project catalog images through the deployment's asset origin. */
export function createCharacterReads(
  source: CatalogSource,
  assetOrigin: () => string | null,
  publishedVersions: () => Promise<readonly VersionKey[]>,
) {
  const getGalleryCharacters = Effect.fn('wiki.character-reads.gallery')(function* (
    version: VersionKey,
  ): Effect.fn.Return<DatasetGalleryCharacter[], unknown> {
    const published = yield* portStep(() => source.loadGalleryCharacters(version));
    // Older manifests name only the full documents. Choose portraits before applying the origin.
    const cards = published ?? (yield* portStep(() => loadCharacterDataset(source, version)))
      .characters.map(projectDatasetGalleryCharacter);
    const origin = assetOrigin();
    if (!origin) return cards;
    const project = <Image extends { url: string }>(image: Image) => ({ ...image, url: projectAssetUrl(image.url, origin) });
    return cards.map((card) => ({
      ...card,
      ...(card.portrait && { portrait: project(card.portrait) }),
      ...(card.femalePortrait && { femalePortrait: project(card.femalePortrait) }),
      ...(card.specialPortrait && { specialPortrait: project(card.specialPortrait) }),
      ...(card.weeklyPortraits && {
        weeklyPortraits: Object.fromEntries(Object.entries(card.weeklyPortraits).map(([tag, image]) => [tag, project(image)])),
      }),
    }));
  });

  /** The character a route segment names in a version, by its name or an alias. */
  const findDatasetCharacterByName = Effect.fn('wiki.character-reads.find-by-name')(function* (
    version: VersionKey,
    rawName: string,
  ) {
    const name = decodeCharacterRouteName(rawName).trim();
    if (!name) return null;
    const character = yield* portStep(() => findCharacterByName(source, version, name));
    return character && projectCharacterAssetOrigin(character);
  });

  const getCharacterTermSummary = Effect.fn('wiki.character-reads.term-summary')(function* (
    version: VersionKey,
    character: CharacterRecord,
  ) {
    return yield* portStep(() => loadCharacterTermSummary(source, version, character));
  });

  const getCharacterNavigationEntries = Effect.fn('wiki.character-reads.navigation-entries')(function* (
    version: VersionKey,
  ) {
    const index = yield* portStep(() => source.loadDatasetIndex(version));
    return index.characters.map(characterNavigationEntry);
  });

  /** Every published version's index, oldest first, read together. */
  const loadPublishedIndexes = Effect.fn('wiki.character-reads.published-indexes')(function* () {
    return yield* loadPublishedDatasetIndexes(source, yield* portStep(() => publishedVersions()));
  });

  const getCharacterRouteContext = Effect.fn('wiki.character-reads.route-context')(function* (
    version: VersionKey,
    rawName: string,
  ) {
    // The availability and navigation reads do not depend on the resolved
    // name's records, so they start with the resolution instead of after it.
    // A missing name settles before them, and ending the read stops them;
    // a resolved name joins both below, where a failure surfaces to the caller.
    const indexesLoading = yield* Effect.forkChild(loadPublishedIndexes(), { startImmediately: true });
    const navigationLoading = yield* Effect.forkChild(getCharacterNavigationEntries(version), { startImmediately: true });
    const character = yield* findDatasetCharacterByName(version, rawName);
    if (!character) return null;

    const [indexes, charactersForNavigation] = yield* Effect.all([
      Fiber.join(indexesLoading),
      Fiber.join(navigationLoading),
    ]);
    const availability = resolveCharacterAvailability(indexes, character.name, character.id);
    if (!availability) return null;

    return {
      character,
      versionsWithCharacter: availability.versions,
      charactersForNavigation,
    } satisfies CharacterRouteContext;
  });

  const getCharacterVersionAvailability = Effect.fn('wiki.character-reads.version-availability')(function* (
    nameValue: string,
  ) {
    const name = decodeCharacterRouteName(nameValue).trim();
    return name ? resolveCharacterAvailability(yield* loadPublishedIndexes(), name) : null;
  });

  function projectCharacterAssetOrigin(character: CharacterRecord): CharacterRecord {
    return {
      ...character,
      images: projectManagedImagesToAssetOrigin(character.images, assetOrigin()),
    };
  }

  return Object.freeze({
    getGalleryCharacters: promiseFunction(getGalleryCharacters),
    findDatasetCharacterByName: promiseFunction(findDatasetCharacterByName),
    getCharacterTermSummary: promiseFunction(getCharacterTermSummary),
    getCharacterNavigationEntries: promiseFunction(getCharacterNavigationEntries),
    getCharacterRouteContext: promiseFunction(getCharacterRouteContext),
    getCharacterVersionAvailability: promiseFunction(getCharacterVersionAvailability),
  });
}
