import 'server-only';

import {
  characterPrimaryPortraitFor,
  type CharacterRecord,
} from '@daoyuan/content/character/domain';
import { characterPath } from '@daoyuan/content/character/routes';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning/policy';

import type {
  ApplauseRankingsBoardData,
} from '@daoyuan/applause/application';
import type {
  RankingsBoardPresentation,
} from '@daoyuan/catalog-rankings/presentation';
import {
  toWikiPortraitSource,
} from '@daoyuan/catalog-data/domain/character';
import type { CatalogReader } from '@daoyuan/catalog-data/server/catalog';

const countFormatter = new Intl.NumberFormat('zh-CN');

/** Board presentation over the catalog the deployment reads portraits and affiliations from. */
export function createBoardPresentation(catalog: Pick<CatalogReader, 'getVersionDataset'>) {
  let presentationCharacters: Promise<Map<number, CharacterRecord>> | undefined;

  /**
   * Default-version catalog lookup for portrait/affiliation enrichment. The
   * applause registry guarantees every active character exists in every
   * published version, so the default version covers the whole board.
   */
  function loadPresentationCharacters(): Promise<Map<number, CharacterRecord>> {
    if (presentationCharacters) return presentationCharacters;

    const dataset = catalog.getVersionDataset(DEFAULT_VERSION_KEY).then(
      (data) => new Map(data.characters.map((character) => [character.id, character])),
    );
    presentationCharacters = dataset;
    void dataset.catch(() => {
      if (presentationCharacters === dataset) presentationCharacters = undefined;
    });
    return dataset;
  }

  /**
   * Enriches a rankings board for display. Portrait/affiliation enrichment is
   * optional page content: a catalog failure degrades to names + links (the
   * link is derived from the registry name and never depends on the dataset).
   */
  async function tryResolveBoardPresentation(
    board: ApplauseRankingsBoardData,
  ): Promise<RankingsBoardPresentation> {
    let characters: Map<number, CharacterRecord> | undefined;
    try {
      characters = await loadPresentationCharacters();
    } catch {
      characters = undefined;
    }

    const weeklyPortraitTag = board.period === 'weekly' ? `WIKI-${board.periodId}` : undefined;

    return {
      period: board.period,
      periodId: board.periodId,
      entries: board.entries
        .filter(({ count }) => count > 0)
        .map((entry, index) => {
          const character = characters?.get(entry.characterId);
          const portrait = character
            ? toWikiPortraitSource(
              (weeklyPortraitTag
                ? character.images?.find((image) => image.tags.includes(weeklyPortraitTag))
                : undefined) ?? characterPrimaryPortraitFor(character),
            )
            : undefined;
          return {
            rank: index + 1,
            characterId: entry.characterId,
            name: entry.name,
            count: entry.count,
            formattedCount: countFormatter.format(entry.count),
            href: characterPath(DEFAULT_VERSION_KEY, entry.name),
            ...(portrait ? { portrait } : {}),
            ...(character?.affiliation ? { affiliation: character.affiliation } : {}),
          };
        }),
    };
  }

  return Object.freeze({ tryResolveBoardPresentation });
}
