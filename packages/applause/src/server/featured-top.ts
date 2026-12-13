import 'server-only';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  getPreviousBeijingWeekId,
  type ApplauseFeaturedTop,
} from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import {
  selectTopWeeklyCharacters,
  type WeeklySortableCharacter,
} from '@daoyuan/content/character/domain';
import type { ApplauseRankingSnapshots } from './ranking-snapshots';

const ACTIVE_CHARACTER_ID_SET = new Set(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId));

export function unavailableFeaturedTop(): ApplauseFeaturedTop {
  return { state: 'unavailable' };
}

function resolveTop(
  weekId: string,
  candidates: readonly WeeklySortableCharacter[],
  counts: ReadonlyMap<number, number>,
): ApplauseFeaturedTop {
  // A zero-applause character is not a legitimate first-row candidate, so a
  // sparse previous week yields a shorter row instead of padding to the cap.
  const applauded = candidates.filter(({ id }) => (
    ACTIVE_CHARACTER_ID_SET.has(id) && (counts.get(id) ?? 0) > 0
  ));
  const characters = selectTopWeeklyCharacters(
    applauded,
    counts,
    APPLAUSE_FEATURED_TOP_LIMIT,
  ).map((character) => ({
    characterId: character.id,
    week: counts.get(character.id) ?? 0,
  }));
  if (characters.length === 0) return unavailableFeaturedTop();

  return {
    state: 'ready',
    source: 'previous',
    weekId,
    characters,
  };
}

/** Project the previous week's rankings onto the characters already loaded by the Gallery. */
export function resolveGalleryFeaturedTop(
  characters: readonly WeeklySortableCharacter[],
  rankingSnapshots: Pick<ApplauseRankingSnapshots, 'readWeekly'>,
  asOf = new Date(),
): Promise<ApplauseFeaturedTop> {
  return runPromise(Effect.suspend(() => {
    const previousWeekId = getPreviousBeijingWeekId(asOf);
    return Effect.map(portStep(() => rankingSnapshots.readWeekly(asOf, previousWeekId)), (snapshot) => {
      const previousCounts = new Map(snapshot.characters.map(({ characterId, week }) => [characterId, week]));
      return resolveTop(previousWeekId, characters, previousCounts);
    });
  }));
}
