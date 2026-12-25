import 'server-only';

import { characterPrimaryPortraitFor } from '@daoyuan/content/character/domain';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { characterPath } from '@daoyuan/content/character/routes';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';

import {
  PODIUM_SIZE,
  type ApplauseRankingsBoardData,
  type RankingsBoardPresentationEntry,
} from '@/features/rankings/rankings-presentation';
import { toWikiAvatarSource, toWikiPortraitSource } from '@/shared/character/portrait';
import type { CatalogReader } from '@/shared/catalog/reader';
import { isWikiDatasetUnavailableError } from '@/platform/catalog/unavailable';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

const countFormatter = new Intl.NumberFormat('zh-CN');

/** Board presentation over the catalog the deployment reads portraits and affiliations from. */
export function createBoardPresentation(catalog: Pick<CatalogReader, 'getVersionDataset'>) {
  /**
   * Default-version catalog lookup for portrait/affiliation enrichment. The
   * applause registry guarantees every active character exists in every
   * published version, so the default version covers the whole board. Each
   * render reads the catalog it pins; nothing is kept for the process.
   */
  const loadPresentationCharacters = Effect.fn('wiki.rankings.load-presentation-characters')(function* (): Effect.fn.Return<Map<number, CharacterRecord>, unknown> {
    const data = yield* portStep(() => catalog.getVersionDataset(DEFAULT_VERSION_KEY));
    return new Map(data.characters.map((character) => [character.id, character]));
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
    const characters = yield* loadPresentationCharacters().pipe(
      // Enrichment is optional: any other catalog failure shows names and links only.
      Effect.catchIf((error) => !isWikiDatasetUnavailableError(error), () => Effect.succeed(undefined)),
    );

    const weeklyPortraitTag = board.period === 'weekly' ? `WIKI-${board.periodId}` : undefined;

    return board.entries
      .filter(({ count }) => count > 0)
      .map((entry, index) => {
        const character = characters?.get(entry.characterId);
        const portrait = character && (
          (weeklyPortraitTag
            ? character.images?.find((image) => image.tags.includes(weeklyPortraitTag))
            : undefined) ?? characterPrimaryPortraitFor(character)
        );
        return {
          rank: index + 1,
          characterId: entry.characterId,
          name: entry.name,
          count: entry.count,
          formattedCount: countFormatter.format(entry.count),
          href: characterPath(DEFAULT_VERSION_KEY, entry.name),
          ...(portrait ? { portrait: index < PODIUM_SIZE ? toWikiPortraitSource(portrait) : toWikiAvatarSource(portrait) } : {}),
          ...(character?.affiliation ? { affiliation: character.affiliation } : {}),
        };
      });
  });

  return Object.freeze({ tryResolveBoardPresentation: promiseFunction(tryResolveBoardPresentation) });
}
