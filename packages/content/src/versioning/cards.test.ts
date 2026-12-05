import semver from 'semver';
import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  CARD_MANIFEST_CORE_VERSIONS,
  DEFAULT_OPENING_CORE_VERSION,
  OPENING_CORE_VERSIONS,
  VERSION_DEFINITIONS,
  WORKSHOP_CHARACTER_POOL_CORE_VERSIONS,
  cardSourceFile,
  formatCardCoreVersionLabel,
  getCardManifestCoreVersionLineage,
  getCardManifestRegistration,
} from './cards';
import { CATALOG_VERSION_REGISTRY, getCatalogVersionRegistration } from './registry';
import { DEFAULT_VERSION_KEY, TERM_INDEX_LATEST_VERSION_KEY, type PublishedCoreVersion } from './policy';

describe('exact card version capabilities', () => {
  it.each([
    ['4.9.0', 'base', false, false],
    ['5.0.0', 'treasure', false, false],
    ['5.1.0', 'treasure', false, false],
    ['5.2.0', 'expanded', true, true],
    ['5.3.0', 'expanded', true, true],
    ['5.4.0', 'expanded', true, true],
    ['5.4.2', 'expanded', true, true],
    ['5.5.0', 'expanded', true, true],
    ['5.5.1', 'expanded', true, true],
    ['5.5.2', 'expanded', true, true],
  ] as const)('preserves reviewed capabilities for %s', (core, componentProfile, pools, opening) => {
    expect(CARD_MANIFEST_CORE_VERSIONS).toContain(core);
    expect(getCardManifestRegistration(core)?.componentProfile).toBe(componentProfile);
    expect(new Set<string>(WORKSHOP_CHARACTER_POOL_CORE_VERSIONS).has(core)).toBe(pools);
    expect(new Set<string>(OPENING_CORE_VERSIONS).has(core)).toBe(opening);
  });

  it('keeps the default opening version independent from the selected Wiki source', () => {
    // Derived from the definitions so each release changes only the registration.
    const openings = VERSION_DEFINITIONS.cards.filter(({ opening }) => opening).map(({ coreVersion }) => coreVersion);
    expect(DEFAULT_OPENING_CORE_VERSION).toBe(openings.at(-1));
    expect(DEFAULT_VERSION_KEY).toBe(VERSION_DEFINITIONS.catalogPolicy.default);
    expect(TERM_INDEX_LATEST_VERSION_KEY).toBe(VERSION_DEFINITIONS.catalogPolicy.termIndexLatest);
    for (const { key, coreVersion } of VERSION_DEFINITIONS.catalog) {
      expect(getCatalogVersionRegistration(key).coreVersion).toBe(coreVersion);
    }
    // A closed series keeps its reviewed selection.
    expect(getCatalogVersionRegistration('v54').coreVersion).toBe('5.4.2');
  });

  it('preserves exact names, aliases, and the identity ancestry of patch publications', () => {
    expect(getCardManifestRegistration('4.9.0')?.formalName).toBe('《道渊》4.9版本');
    expect(getCardManifestRegistration('5.3.0')).toMatchObject({
      formalName: '《道渊》v5.3',
      aliases: ['《道渊》v5.31'],
    });
    expect(getCardManifestRegistration('5.4.0')?.formalName).toBe('《道渊》v5.4');
    expect(getCardManifestRegistration('5.4.2')?.formalName).toBe('《道渊》v5.4.2');
    expect(getCardManifestCoreVersionLineage('5.4.2')).toEqual([
      '5.4.2', '5.4.0', '5.3.0', '5.2.0',
    ]);
    expect(getCardManifestCoreVersionLineage('5.1.0')).toEqual(['5.1.0']);
    expect(getCardManifestRegistration('5.5.1')?.formalName).toBe('《道渊》v5.5.1');
    expect(getCardManifestCoreVersionLineage('5.5.1')).toEqual([
      '5.5.1', '5.5.0', '5.4.2', '5.4.0', '5.3.0', '5.2.0',
    ]);
    expect(getCardManifestRegistration('5.5.2')?.formalName).toBe('《道渊》v5.5.2');
    expect(getCardManifestCoreVersionLineage('5.5.2')).toEqual([
      '5.5.2', '5.5.1', '5.5.0', '5.4.2', '5.4.0', '5.3.0', '5.2.0',
    ]);
  });

  const newestCore = semver.rsort(VERSION_DEFINITIONS.cards.map(({ coreVersion }) => coreVersion))[0]!;
  const unregisteredPatch = semver.inc(newestCore, 'patch')!;
  it.each(['5.3', ' 5.3.0 ', unregisteredPatch, '《道渊》v5.31'])(
    'does not normalize or guess an exact registration for %s',
    (coreVersion) => {
      expect(getCardManifestRegistration(coreVersion)).toBeUndefined();
    },
  );

  it('uses exact source paths and preserves nonzero patches in UI labels', () => {
    expect(cardSourceFile('5.4.0')).toBe('data/cards/5.4.0/source.json');
    expect(cardSourceFile('5.4.2')).toBe('data/cards/5.4.2/source.json');
    expect(formatCardCoreVersionLabel('5.2.0')).toBe('5.2');
    expect(formatCardCoreVersionLabel('5.4.2')).toBe('5.4.2');
    expectTypeOf(cardSourceFile('5.4.2')).toEqualTypeOf<'data/cards/5.4.2/source.json'>();
  });

  it('retains the relation between each Wiki series key and its selected core type', () => {
    type V54 = Extract<(typeof CATALOG_VERSION_REGISTRY)[number], { key: 'v54' }>;
    expectTypeOf<V54['coreVersion']>().toEqualTypeOf<'5.4.2'>();
    expectTypeOf<Extract<PublishedCoreVersion, '5.4.0'>>().toEqualTypeOf<never>();
  });
});
