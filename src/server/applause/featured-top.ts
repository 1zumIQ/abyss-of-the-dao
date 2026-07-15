import 'server-only';

import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  type ApplauseFeaturedTop,
  type ApplauseFeaturedTopByVersion,
  type ApplauseFeaturedTopSource,
} from '../../applause/contracts';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../../applause/registry';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@/modules/catalog/versioning';
import {
  selectTopWeeklyCharacters,
  type WeeklySortableCharacter,
} from '../../domain/galleryOrdering';
import { loadDatasetIndex } from '@/modules/catalog/data/server';

type FeaturedTopDataset = {
  characters: readonly WeeklySortableCharacter[];
};

export type FeaturedTopDatasetLoader = (
  version: PublishedVersionKey,
) => Promise<FeaturedTopDataset>;

export type FeaturedTopResolutionInput = {
  currentWeekId: string;
  previousWeekId: string;
  currentCounts: ReadonlyMap<number, number>;
  previousCounts?: ReadonlyMap<number, number>;
  loadDataset?: FeaturedTopDatasetLoader;
};

const ACTIVE_CHARACTER_IDS = new Set(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
);

function unavailableFeaturedTop(): ApplauseFeaturedTop {
  return { state: 'unavailable' };
}

export function unavailableFeaturedTopByVersion(): ApplauseFeaturedTopByVersion {
  return Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
    version,
    unavailableFeaturedTop(),
  ])) as ApplauseFeaturedTopByVersion;
}

function resolveTop(
  source: ApplauseFeaturedTopSource,
  weekId: string,
  candidates: readonly WeeklySortableCharacter[],
  counts: ReadonlyMap<number, number>,
): ApplauseFeaturedTop {
  const characters = selectTopWeeklyCharacters(
    candidates,
    counts,
    APPLAUSE_FEATURED_TOP_LIMIT,
  ).map((character) => ({
    characterId: character.id,
    week: counts.get(character.id) ?? 0,
  }));
  if (characters.length === 0) return unavailableFeaturedTop();

  return {
    state: 'ready',
    source,
    weekId,
    characters,
  };
}

function hasPositiveCount(
  candidates: readonly WeeklySortableCharacter[],
  counts: ReadonlyMap<number, number>,
): boolean {
  return candidates.some((character) => (counts.get(character.id) ?? 0) > 0);
}

export async function resolveFeaturedTopByVersion({
  currentWeekId,
  previousWeekId,
  currentCounts,
  previousCounts,
  loadDataset = loadDatasetIndex,
}: FeaturedTopResolutionInput): Promise<ApplauseFeaturedTopByVersion> {
  const entries = await Promise.all(PUBLISHED_VERSION_KEYS.map(async (version) => {
    try {
      const dataset = await loadDataset(version);
      const candidates = dataset.characters.filter(({ id }) => ACTIVE_CHARACTER_IDS.has(id));
      const usePrevious = previousCounts !== undefined
        && hasPositiveCount(candidates, previousCounts);
      return [
        version,
        resolveTop(
          usePrevious ? 'previous' : 'current',
          usePrevious ? previousWeekId : currentWeekId,
          candidates,
          usePrevious && previousCounts ? previousCounts : currentCounts,
        ),
      ] as const;
    } catch {
      // Per-version static metadata is optional for the primary weekly ranking.
      return [version, unavailableFeaturedTop()] as const;
    }
  }));

  return Object.fromEntries(entries) as ApplauseFeaturedTopByVersion;
}
