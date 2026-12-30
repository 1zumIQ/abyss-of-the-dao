import 'server-only';

import type { DatasetGalleryCharacter } from '@daoyuan/data/artifacts';
import { characterPath } from '@daoyuan/content/character/routes';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';

import {
  PODIUM_SIZE,
  type ApplauseRankingsBoardData,
  type RankingsBoardPresentationEntry,
} from '@/features/rankings/rankings-presentation';
import { toWikiAvatarSource } from '@/shared/character/portrait';
import type { CatalogReader } from '@/shared/catalog/reader';
import { isWikiDatasetUnavailableError } from '@/platform/catalog/unavailable';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

const countFormatter = new Intl.NumberFormat('zh-CN');

/** Board presentation over the catalog the deployment reads portraits and affiliations from. */
export function createBoardPresentation(catalog: Pick<CatalogReader, 'getGalleryCharacters'>) {
  /**
   * Default-version catalog lookup for portrait/affiliation enrichment. The
   * applause registry guarantees every active character exists in every
   * published version, so the default version covers the whole board. Each
   * render reads the catalog it pins; nothing is kept for the process.
   */
  const loadPresentationCharacters = Effect.fn('wiki.rankings.load-presentation-characters')(function* (): Effect.fn.Return<Map<number, DatasetGalleryCharacter>, unknown> {
    const characters = yield* portStep(() => catalog.getGalleryCharacters(DEFAULT_VERSION_KEY));
    return new Map(characters.map((character) => [character.id, character]));
  });

  /**
   * Enriches a rankings board for display. Portrait/affiliation enrichment is
   * optional page content: a catalog failure degrades to names + links (the
   * link is derived from the registry name and never depends on the dataset).
   * Unusable published bytes are not such a failure: they fail the render,
   * which is then not stored, instead of storing the degraded board.
   */
  const tryResolveBoardPresentation = Effect.fn('wiki.rankings.resolve-board-presentation')(function* (
    board: ApplauseRankingsBoardData,
  ): Effect.fn.Return<RankingsBoardPresentationEntry[], unknown> {
    const ranked = board.entries.filter(({ count }) => count > 0);
    if (ranked.length === 0) return [];
    const characters = yield* loadPresentationCharacters().pipe(
      // Enrichment is optional: any other catalog failure shows names and links only.
      Effect.catchIf((error) => !isWikiDatasetUnavailableError(error), () => Effect.succeed(undefined)),
    );

    const weeklyPortraitTag = board.period === 'weekly' ? `WIKI-${board.periodId}` : undefined;

    return ranked.map((entry, index) => {
      const character = characters?.get(entry.characterId);
      const portrait = (weeklyPortraitTag ? character?.weeklyPortraits?.[weeklyPortraitTag] : undefined)
        ?? character?.portrait;
      return {
        rank: index + 1,
        characterId: entry.characterId,
        name: entry.name,
        count: entry.count,
        formattedCount: countFormatter.format(entry.count),
        href: characterPath(DEFAULT_VERSION_KEY, entry.name),
        ...(portrait ? { portrait: index < PODIUM_SIZE ? portrait : toWikiAvatarSource(portrait) } : {}),
        ...(character?.portrait && character.portrait.url !== portrait?.url
          ? { detailPortrait: toWikiAvatarSource(character.portrait) }
          : {}),
        ...(character?.affiliation ? { affiliation: character.affiliation } : {}),
      };
    });
  });

  return Object.freeze({ tryResolveBoardPresentation: promiseFunction(tryResolveBoardPresentation) });
}
