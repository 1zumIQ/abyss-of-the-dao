import { describe, expect, it } from 'vitest';

import { parseWorkshopPackageSegment, workshopPackagePath } from '@daoyuan/content/wiki-dataset/routes';
import { workshopDymodPackageIdSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

/**
 * The Wiki's request proxy restates Workshop's package ID grammar without a
 * schema. These cases walk every part of both patterns, so a change to
 * either one that the other does not follow fails here.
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

describe('the Wiki copy of the Workshop package ID grammar', () => {
  it.each(candidates)('agrees with the Workshop schema on %j', (candidate) => {
    expect(parseWorkshopPackageSegment(candidate) !== null)
      .toBe(workshopDymodPackageIdSchemaV1.safeParse(candidate).success);
  });

  it('round-trips every accepted ID through its route segment', () => {
    for (const candidate of candidates.filter((id) => workshopDymodPackageIdSchemaV1.safeParse(id).success)) {
      const segment = workshopPackagePath(candidate).slice('/packages/'.length);
      expect(parseWorkshopPackageSegment(segment)).toBe(candidate);
    }
  });
});
