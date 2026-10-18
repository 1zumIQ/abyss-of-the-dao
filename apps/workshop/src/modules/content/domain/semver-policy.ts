import semver from 'semver';

const COMPARATOR_OPERATOR_PREFIX = /^[<>=~^]+/u;

/** Returns whether a valid SemVer range explicitly names a prerelease. */
export function hasExplicitPrereleaseComparator(range: string): boolean {
  if (semver.validRange(range) === null) return false;

  /**
   * Inspect only complete author tokens with semver itself. Range#set cannot
   * be used here because caret, tilde, and x-ranges synthesize `-0` upper
   * bounds. Keeping build metadata in the same token also prevents text such
   * as `1.2.3+build.9.9.9-alpha` from creating a false prerelease match.
   */
  return range.split(/\s+|\|\|/u).some((token) => {
    const versionToken = token.replace(COMPARATOR_OPERATOR_PREFIX, '');
    const parsed = semver.parse(versionToken);
    return parsed !== null && parsed.prerelease.length > 0;
  });
}

/** Release relationships accept valid ranges that never name prereleases. */
export function isReleaseOnlySemverRange(range: string): boolean {
  return semver.validRange(range) !== null && !hasExplicitPrereleaseComparator(range);
}
