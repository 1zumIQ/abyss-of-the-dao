import { mixUint32 } from '@daoyuan/ui/stable-random';

/** Browser-only display ordering; it does not change Registry queries, cursors,
 * or signed snapshot bytes. */
export const publicDirectorySorts = ['latest', 'random', 'downloads'] as const;

export type PublicDirectorySort = (typeof publicDirectorySorts)[number];

/** Random ordering presents a fresh discovery sequence on each directory visit. */
export const DEFAULT_PUBLIC_DIRECTORY_SORT: PublicDirectorySort = 'random';

/** Download ranking requires the complete catalog, since ranking a loaded subset
 * would misrepresent the overall leaders. Random ordering is stable before all
 * pages arrive, but its reveal gate waits for the final set because later pages
 * may insert cards before visible entries. See ConsumerPackageDirectory. */
export function needsCompleteDirectory(sort: PublicDirectorySort): boolean {
  return sort === 'downloads';
}

export type DirectoryOrderOptions = Readonly<{
  /** Seed for this document; null during SSR and hydration keeps source order. */
  seed: number | null;
  downloadCounts: ReadonlyMap<string, number> | null;
}>;

function seededPackageScore(seed: number, packageId: string): number {
  let hash = 0x811c_9dc5;
  for (let index = 0; index < packageId.length; index += 1) {
    hash = Math.imul(hash ^ packageId.charCodeAt(index), 0x0100_0193);
  }
  return mixUint32((seed >>> 0) ^ (hash >>> 0));
}

/** Binary identity comparison provides a stable collision fallback without ICU. */
function comparePackageIds(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** A seed and package ID determine each score; binary ID order breaks ties.
 * Input order and filtering do not change surviving items relative to each other.
 * Pagination preserves existing relative order but can insert earlier cards,
 * so the reveal gate still waits for the final set. */
function orderedByStableRandom<Item extends { packageId: string }>(
  items: readonly Item[],
  seed: number,
): Item[] {
  const scores = new Map<string, number>();
  for (const item of items) {
    scores.set(item.packageId, seededPackageScore(seed, item.packageId));
  }

  return [...items].sort((left, right) => {
    const scoreDelta = (scores.get(left.packageId) ?? 0) - (scores.get(right.packageId) ?? 0);
    return scoreDelta !== 0 ? scoreDelta : comparePackageIds(left.packageId, right.packageId);
  });
}

/** Latest preserves Registry cursor order; random uses a stable seeded order;
 * downloads sorts by count with Registry order for ties. Missing seed/counts
 * preserves source order until the final presentation can be shown. */
export function orderDirectoryItems<Item extends { packageId: string }>(
  items: readonly Item[],
  sort: PublicDirectorySort,
  options: DirectoryOrderOptions,
): readonly Item[] {
  if (sort === 'random') {
    return options.seed === null ? items : orderedByStableRandom(items, options.seed);
  }

  const { downloadCounts } = options;
  if (sort === 'downloads' && downloadCounts) {
    return [...items].sort((left, right) => (
      (downloadCounts.get(right.packageId) ?? 0) - (downloadCounts.get(left.packageId) ?? 0)
    ));
  }

  return items;
}
