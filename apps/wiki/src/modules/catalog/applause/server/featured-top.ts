import 'server-only';

import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  type ApplauseFeaturedTop,
  type ApplauseFeaturedTopByVersion,
} from '@daoyuan/catalog/applause/protocol';
import { getPreviousBeijingWeekId } from '@daoyuan/catalog/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/catalog/applause/domain';
import {
  selectTopWeeklyCharacters,
  type WeeklySortableCharacter,
} from '@daoyuan/catalog/character/domain';
import type { ApplauseRepository } from '@/modules/catalog/applause/application';

type FeaturedTopDataset = {
  characters: readonly WeeklySortableCharacter[];
};

export type FeaturedTopDatasetLoader = (
  version: string,
) => Promise<FeaturedTopDataset>;

export type FeaturedTopResolutionInput = {
  previousWeekId: string;
  previousCounts: ReadonlyMap<number, number>;
  publishedVersionKeys: readonly string[];
  loadDataset: FeaturedTopDatasetLoader;
};

const ACTIVE_CHARACTER_IDS = Object.freeze(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
);
const ACTIVE_CHARACTER_ID_SET = new Set(ACTIVE_CHARACTER_IDS);

export function unavailableFeaturedTop(): ApplauseFeaturedTop {
  return { state: 'unavailable' };
}

export function unavailableFeaturedTopByVersion(
  publishedVersionKeys: readonly string[],
): ApplauseFeaturedTopByVersion {
  return Object.fromEntries(publishedVersionKeys.map((version) => [
    version,
    unavailableFeaturedTop(),
  ])) as ApplauseFeaturedTopByVersion;
}

function resolveTop(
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
    source: 'previous',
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

/**
 * Resolves the previous-week Top N per published version. Strict: an empty,
 * missing, or otherwise invalid previous week never falls back to the current
 * week — the featured row is simply unavailable for that version.
 */
export async function resolveFeaturedTopByVersion({
  previousWeekId,
  previousCounts,
  publishedVersionKeys,
  loadDataset,
}: FeaturedTopResolutionInput): Promise<ApplauseFeaturedTopByVersion> {
  const entries = await Promise.all(publishedVersionKeys.map(async (version) => {
    try {
      const dataset = await loadDataset(version);
      const candidates = dataset.characters.filter(({ id }) => ACTIVE_CHARACTER_ID_SET.has(id));
      if (!hasPositiveCount(candidates, previousCounts)) {
        return [version, unavailableFeaturedTop()] as const;
      }
      return [
        version,
        resolveTop(previousWeekId, candidates, previousCounts),
      ] as const;
    } catch {
      // Per-version static metadata is optional for the weekly ranking.
      return [version, unavailableFeaturedTop()] as const;
    }
  }));

  return Object.fromEntries(entries) as ApplauseFeaturedTopByVersion;
}

export type GalleryFeaturedTopResolutionInput = {
  version: string;
  now?: () => Date;
  repository: Pick<ApplauseRepository, 'readWeeklyRankings'>;
  publishedVersionKeys: readonly string[];
  loadDataset: FeaturedTopDatasetLoader;
};

/**
 * SSR resolver for the Gallery featured row. Any failure along the whole
 * chain (runtime config, Redis read, dataset projection) maps to
 * `unavailable` and never blocks the surrounding page render.
 */
export async function resolveGalleryFeaturedTop({
  version,
  now = () => new Date(),
  repository,
  publishedVersionKeys,
  loadDataset,
}: GalleryFeaturedTopResolutionInput): Promise<ApplauseFeaturedTop> {
  try {
    const previousWeekId = getPreviousBeijingWeekId(now());
    const previousCounts = await repository.readWeeklyRankings(
      ACTIVE_CHARACTER_IDS,
      previousWeekId,
    );
    const byVersion = await resolveFeaturedTopByVersion({
      previousWeekId,
      previousCounts,
      publishedVersionKeys,
      loadDataset,
    });
    return byVersion[version] ?? unavailableFeaturedTop();
  } catch {
    return unavailableFeaturedTop();
  }
}
