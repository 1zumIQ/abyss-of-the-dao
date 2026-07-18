import { describe, expect, it } from '@jest/globals';

import {
  hasExplicitPrereleaseComparator,
  isReleaseOnlySemverRange,
} from './semver-policy';

describe('release-only SemVer range policy', () => {
  it.each([
    '^1.2.3',
    '~1.2.3',
    '1.2.x',
    '>=1.2.3 <2.0.0',
    '1.2.3 - 2.0.0',
    '1.2.3+build.9.9.9-alpha',
    '>=1.2.3+meta.2.0.0-rc.1',
    '*',
  ])('accepts a release range without treating synthetic -0 bounds as authored: %s', (range) => {
    expect(hasExplicitPrereleaseComparator(range)).toBe(false);
    expect(isReleaseOnlySemverRange(range)).toBe(true);
  });

  it.each([
    '1.2.3-alpha.1',
    '>=1.2.3-rc.1 <2.0.0',
    '1.2.3 - 2.0.0-beta.2',
    '^1.2.3-0',
    'v1.2.3-preview+build.4',
    '>=v1.2.3-rc.1+build.9',
  ])('rejects an explicitly authored prerelease comparator: %s', (range) => {
    expect(hasExplicitPrereleaseComparator(range)).toBe(true);
    expect(isReleaseOnlySemverRange(range)).toBe(false);
  });

  it('does not classify invalid range text as a release-only range', () => {
    expect(hasExplicitPrereleaseComparator('not a range')).toBe(false);
    expect(isReleaseOnlySemverRange('not a range')).toBe(false);
  });
});
