import { describe, expect, it } from 'vitest';
import { SHEETS } from '../art/index';
import { carrierOf } from './isles';
import { poseOf } from './movement';

describe('carrierOf', () => {
  const palace = SHEETS.find(({ key }) => key === 'cutouts/taiyang')?.pieces.find(({ kind }) => kind === 'isle');
  if (!palace) throw new Error('the palace hangs over its crater');

  it('moves what lives on land in the air along with it', () => {
    expect(carrierOf(palace.hinge)?.move(41)).toEqual(poseOf(palace, 41, 0).move);
    expect(carrierOf([palace.hinge[0] + 20, palace.hinge[1]])?.move(41)[1]).not.toBe(0);
  });

  it('leaves everything else where it is', () => {
    expect(carrierOf([palace.hinge[0], palace.hinge[1] - 60])).toBeUndefined();
  });
});
