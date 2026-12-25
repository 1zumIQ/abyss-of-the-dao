import semver from 'semver';
import * as z from 'zod';

/** Any range node-semver reads; `classifyWorkshopSemverRange` narrows it to stable author input. */
export const semverRangeSchema = z.string().min(1).refine(
  (value) => semver.validRange(value) !== null,
  'Expected a valid SemVer range',
);

const COMPARATOR_OPERATOR_PREFIX = /^[<>=~^]+/u;

export function classifyWorkshopSemverRange(range: string): 'invalid' | 'prerelease' | 'stable' {
  if (semver.validRange(range) === null) return 'invalid';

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
  }) ? 'prerelease' : 'stable';
}
