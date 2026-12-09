import fc from 'fast-check';
import semver from 'semver';
import { describe, expect, it } from 'vitest';

import { extractDaoYuanCoreVersion } from './core-version';

const MARKER = '道渊';

const component = fc.nat(1_000_000);
/** Text before the first marker; it may hold versions of its own. */
const prefix = fc.string({ unit: fc.constantFrom('道', '渊', 'v', '5', '.', '4', ' ', '《', 'x'), maxLength: 12 })
  .filter((value) => `${value}${MARKER}`.indexOf(MARKER) === value.length);
/** Text that never begins a version token. */
const separator = fc.constantFrom('', ' ', '》', '》v', '》V', ' v ', '版本', '：v', '_v');
/** Text that ends a version token without extending it. */
const suffix = fc.constantFrom('', '版本', '）', ' 角色卡', '·重制', '】');
/** Characters a malformed or decorated version token can contain. */
const noisyTail = fc.string({
  unit: fc.constantFrom('0', '1', '9', '.', 'v', 'V', '+', '-', '_', 'a', 'Z', ' ', '版', '道', '渊', '》'),
  maxLength: 16,
});

describe('DaoYuan core version extraction', () => {
  it('reads the canonical version a card name states after the marker, whatever precedes it', () => {
    fc.assert(
      fc.property(prefix, separator, component, component, component, fc.boolean(), suffix, (
        before, between, major, minor, patch, twoPart, after,
      ) => {
        const stated = twoPart ? `${major}.${minor}` : `${major}.${minor}.${patch}`;
        const expected = `${major}.${minor}.${twoPart ? 0 : patch}`;
        expect(extractDaoYuanCoreVersion(`${before}${MARKER}${between}${stated}${after}`))
          .toEqual({ success: true, coreVersion: expected });
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('never admits a version component with a leading zero', () => {
    fc.assert(
      fc.property(separator, component, component, component, fc.integer({ min: 0, max: 2 }), suffix, (
        between, major, minor, patch, padded, after,
      ) => {
        const components = [major, minor, patch].map(String);
        components[padded] = `0${components[padded]}`;
        expect(extractDaoYuanCoreVersion(`${MARKER}${between}${components.join('.')}${after}`))
          .toEqual({ success: false, reason: 'invalid_version' });
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });

  it('answers only canonical stable SemVer cores for any text after the marker', () => {
    fc.assert(
      fc.property(prefix, noisyTail, (before, tail) => {
        const result = extractDaoYuanCoreVersion(`${before}${MARKER}${tail}`);
        if (!result.success) return;
        expect(semver.valid(result.coreVersion)).toBe(result.coreVersion);
        expect(semver.prerelease(result.coreVersion)).toBeNull();
        expect(result.coreVersion).toMatch(/^\d+\.\d+\.\d+$/u);
      }),
      { numRuns: 300, seed: 20261210 },
    );
  });
});
