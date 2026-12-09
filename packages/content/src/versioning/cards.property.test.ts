import fc from 'fast-check';
import semver from 'semver';
import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_CORE_VERSIONS,
  VERSION_DEFINITIONS,
  formatCardCoreVersionLabel,
  getCardManifestCoreVersionLineage,
} from './cards';
import { extractDaoYuanCoreVersion } from './core-version';

const registeredCoreVersions = VERSION_DEFINITIONS.cards.map(({ coreVersion }) => coreVersion);

describe('registered card definitions', () => {
  it('for every adjacent pair of cards, keeps the registration in strictly ascending release order', () => {
    for (let index = 1; index < registeredCoreVersions.length; index += 1) {
      expect(
        semver.lt(registeredCoreVersions[index - 1]!, registeredCoreVersions[index]!),
        `${registeredCoreVersions[index - 1]} before ${registeredCoreVersions[index]}`,
      ).toBe(true);
    }
  });

  it.each(CARD_MANIFEST_CORE_VERSIONS)(
    'for every registered CardManifest card, %s inherits only from strictly earlier registered cards',
    (coreVersion) => {
      const lineage = getCardManifestCoreVersionLineage(coreVersion);
      expect(lineage[0]).toBe(coreVersion);
      for (let index = 1; index < lineage.length; index += 1) {
        const ancestor = lineage[index]!;
        const descendant = lineage[index - 1]!;
        expect(semver.lt(ancestor, descendant)).toBe(true);
        expect(registeredCoreVersions.indexOf(ancestor))
          .toBeLessThan(registeredCoreVersions.indexOf(descendant));
      }
    },
  );

  it.each(VERSION_DEFINITIONS.cards.map(({ coreVersion, formalName }) => [coreVersion, formalName] as const))(
    'for every registered card, %s is the version its formal name %s states',
    (coreVersion, formalName) => {
      expect(extractDaoYuanCoreVersion(formalName)).toEqual({ success: true, coreVersion });
    },
  );
});

describe('card core version labels', () => {
  it('for every canonical core version with components up to 15, names exactly one version', () => {
    const owners = new Map<string, string>();
    for (let major = 0; major <= 15; major += 1) {
      for (let minor = 0; minor <= 15; minor += 1) {
        for (let patch = 0; patch <= 15; patch += 1) {
          const coreVersion = `${major}.${minor}.${patch}`;
          const label = formatCardCoreVersionLabel(coreVersion);
          expect(owners.get(label), label).toBeUndefined();
          owners.set(label, coreVersion);
        }
      }
    }
  });

  it('names a canonical version by a prefix that a zero patch alone may shorten', () => {
    fc.assert(
      fc.property(fc.nat(10_000), fc.nat(10_000), fc.nat(10_000), (major, minor, patch) => {
        const coreVersion = `${major}.${minor}.${patch}`;
        const label = formatCardCoreVersionLabel(coreVersion);
        expect(label === coreVersion || `${label}.0` === coreVersion).toBe(true);
        expect(label.startsWith(`${major}.${minor}`)).toBe(true);
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });
});
