import { describe, expect, it } from 'vitest';
import { SHEETS } from './art/index';
import { carriedAt } from './cutouts';
import { poseOf } from './movement';

describe('carriedAt', () => {
  const palace = SHEETS.find(({ key }) => key === 'cutouts/taiyang')?.pieces.find(({ kind }) => kind === 'isle');
  if (!palace) throw new Error('the palace hangs over its crater');

  it('moves what lives on land in the air along with it', () => {
    expect(carriedAt(palace.hinge, 41)).toEqual(poseOf(palace, 41, 0).move);
    expect(carriedAt([palace.hinge[0] + 20, palace.hinge[1]], 41)[1]).not.toBe(0);
  });

  it('leaves everything else where it is', () => {
    expect(carriedAt([palace.hinge[0], palace.hinge[1] - 60], 41)).toEqual([0, 0]);
  });
});
