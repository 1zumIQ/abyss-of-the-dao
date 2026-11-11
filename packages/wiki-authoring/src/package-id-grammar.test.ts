import { describe, expect, it } from 'vitest';

import { WORKSHOP_PACKAGE_ID_PATTERN } from '@daoyuan/content/workshop-identity';
import { workshopDymodPackageIdSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/manifest';

/**
 * Workshop's package ID grammar has one definition,
 * `@daoyuan/content/workshop-identity`. The Workshop entry index schema and
 * the manifest schema both take it from there. These cases walk every part
 * of the pattern, so a consumer that stops using it, or composes it
 * differently, fails here.
 */
const publisher = `pub_v1_${'0a'.repeat(16)}`;
const candidates = [
  'dlc:daoyuan.a',
  'dlc:daoyuan.a1',
  'dlc:daoyuan.a_b',
  'dlc:daoyuan.a_1_b2',
  `mod:${publisher}.a`,
  `mod:${publisher}.a_b_c`,
  `mod:pub_v12_${'f'.repeat(32)}.a9`,
  '',
  'dlc:daoyuan.',
  'dlc:daoyuan.1a',
  'dlc:daoyuan.A',
  'dlc:daoyuan.a_',
  'dlc:daoyuan.a__b',
  'dlc:daoyuan.a-b',
  'dlc:other.a',
  'dlc:daoyuan.a\n',
  ' dlc:daoyuan.a',
  'mod:daoyuan.a',
  `mod:${publisher}`,
  `mod:${publisher}.`,
  `mod:${publisher}.1`,
  `mod:${publisher}.a.b`,
  `mod:pub_v0_${'0'.repeat(32)}.a`,
  `mod:pub_v01_${'0'.repeat(32)}.a`,
  `mod:pub_v1_${'0'.repeat(31)}.a`,
  `mod:pub_v1_${'0'.repeat(33)}.a`,
  `mod:pub_v1_${'G'.repeat(32)}.a`,
  `mod:pub_v1_${'A'.repeat(32)}.a`,
  `pkg:${publisher}.a`,
  `${publisher}.a`,
  'workshop',
  'v55',
];

describe('the consumers of the Workshop package ID grammar', () => {
  it.each(candidates)('agree with the grammar on %j', (candidate) => {
    const accepted = WORKSHOP_PACKAGE_ID_PATTERN.test(candidate);
    expect({
      entryIndexSchema: workshopDymodPackageIdSchemaV1.safeParse(candidate).success,
      manifestSchema: packageIdSchemaV1.safeParse(candidate).success,
    }).toEqual({ entryIndexSchema: accepted, manifestSchema: accepted });
  });
});
