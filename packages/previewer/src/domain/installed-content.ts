import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';

/**
 * Compare the fields controlled by a release or patch after projecting to the
 * host's vocabulary. Runtime-only differences are still writable on restore.
 */
export function compareInstalledContent(
  observed: unknown,
  expected: unknown,
  withoutRuntimeState?: (value: unknown) => unknown,
) {
  if (safeCanonicalJsonEquals(observed, expected)) return 'exact';
  if (withoutRuntimeState && safeCanonicalJsonEquals(
    withoutRuntimeState(observed),
    withoutRuntimeState(expected),
  )) return 'runtime-only';
  return 'modified';
}

export type InstalledContentComparison = ReturnType<typeof compareInstalledContent>;

/**
 * A missing baseline cannot prove a match or authorize a reset. A different
 * owner version already requires installing the new original.
 */
export type InstalledContentObservation = InstalledContentComparison | 'unverified' | 'owner-changed';

export function matchesInstalledContent(comparison: InstalledContentObservation | null) {
  return comparison === 'exact' || comparison === 'runtime-only';
}

export function canRestoreObservedContent(comparison: InstalledContentObservation | null | undefined) {
  return comparison === 'modified' || comparison === 'runtime-only';
}
