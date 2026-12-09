import fc from 'fast-check';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { describe, expect, it } from 'vitest';

import {
  cleanupAffiliations,
  mergeCharacterOverlayMaps,
  parseVersionedCharacterOverlayMap,
  resolveCharacterOverlaysForVersion,
  type CharacterOverlayMap,
} from './data-cleaner';

const OBJECT_PROTOTYPE_NAMES = [...new Set(['__proto__', ...Object.getOwnPropertyNames(Object.prototype)])];
const version = REGISTERED_VERSION_KEYS[0]!;

describe('character overlay maps', () => {
  it.each(OBJECT_PROTOTYPE_NAMES)('for every Object.prototype name, merges the overlays of a character named %s', (name) => {
    const source = JSON.stringify({
      $all: { 甲: { realm: '金丹期', aliases: ['乙'] } },
      [version]: { 甲: { gender: '女' } },
    }).replaceAll('"甲"', JSON.stringify(name));

    const overlays = resolveCharacterOverlaysForVersion(
      {},
      parseVersionedCharacterOverlayMap(JSON.parse(source) as unknown, 'overlays'),
      version,
    );

    expect(Object.keys(overlays)).toEqual([name]);
    expect(Object.getOwnPropertyDescriptor(overlays, name)?.value).toMatchObject({
      realm: '金丹期',
      aliases: ['乙'],
      gender: '女',
    });
    expect(Object.getPrototypeOf(overlays)).toBe(Object.prototype);
  });

  const nameArb = fc.constantFrom('甲', '乙', '__proto__', 'constructor', 'toString', 'hasOwnProperty');
  const overlayArb = fc.record({
    name: fc.constantFrom('丙', '丁'),
    description: fc.constantFrom('一', '二'),
    realm: fc.constantFrom('金丹期', '元婴期'),
    gender: fc.constantFrom('男' as const, '女' as const),
    aliases: fc.array(fc.constantFrom('戊', '己'), { maxLength: 2 }),
  }, { requiredKeys: [] });
  const mapArb = fc.array(fc.tuple(nameArb, overlayArb), { maxLength: 4 }).map((entries) => {
    const map: CharacterOverlayMap = {};
    for (const [name, overlay] of entries) {
      Object.defineProperty(map, name, { value: overlay, enumerable: true, writable: true, configurable: true });
    }
    return map;
  });

  it('merges overlay maps associatively, the later map winning each field it states', () => {
    fc.assert(
      fc.property(mapArb, mapArb, mapArb, (first, second, third) => {
        const merged = mergeCharacterOverlayMaps(first, second, third);
        expect(mergeCharacterOverlayMaps(mergeCharacterOverlayMaps(first, second), third)).toEqual(merged);
        expect(mergeCharacterOverlayMaps(first, mergeCharacterOverlayMaps(second, third))).toEqual(merged);

        const maps = [first, second, third];
        const names = new Set(maps.flatMap((map) => Object.keys(map)));
        expect(new Set(Object.keys(merged))).toEqual(names);
        for (const name of names) {
          const stated = maps.flatMap((map) => (Object.hasOwn(map, name) ? [map[name]!] : []));
          const result = Object.getOwnPropertyDescriptor(merged, name)?.value as Record<string, unknown>;
          for (const field of ['name', 'description', 'realm', 'gender', 'aliases'] as const) {
            const last = [...stated].reverse().find((overlay) => overlay[field] !== undefined)?.[field];
            expect(result[field]).toEqual(last);
          }
        }
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });
});

describe('affiliation cleanup', () => {
  const unit = fc.constantFrom(
    '天', '剑', '宗', '长老', '弟子', '散修', '某', ' ', '　', '，', '、', '（', '）', '/', '+', '；',
    '𠀀', '𪚥', 'a', '内门弟子',
  );
  const knownFactionsArb = fc.uniqueArray(fc.constantFrom('天剑宗', '某宗', '剑阁', '𠀀宗'), { maxLength: 3 });

  it('names only unique, non-empty, normalized and well-formed affiliations', () => {
    fc.assert(
      fc.property(fc.string({ unit, maxLength: 16 }), knownFactionsArb, (raw, knownFactions) => {
        const affiliations = cleanupAffiliations(raw, knownFactions);
        expect(new Set(affiliations).size).toBe(affiliations.length);
        for (const affiliation of affiliations) {
          expect(affiliation).not.toBe('');
          expect(affiliation.trim()).toBe(affiliation);
          expect(affiliation).not.toMatch(/\s{2}|[^\S ]/u);
          expect(affiliation).not.toMatch(/\p{Cs}/u);
        }
      }),
      { numRuns: 300, seed: 20261209 },
    );
  });
});
