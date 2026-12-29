import { describe, expect, it } from 'vitest';
import { APE } from '../art/ape';
import { BOTTLE } from '../art/bottle';
import { TARGET_IDS, TARGETS } from '../art/encounters';
import { FEATHER } from '../art/feather';
import { overlap } from '../art/ground';
import { PINS, webSpot } from '../art/web';
import type { Encounter } from '../render/encounter';
import { createEncounters } from '../render/encounters';
import { ALCHEMY_TIME, discipleAt, roofAt } from './alchemy';
import { apeAt } from './ape';
import { bottleAt, craneAt } from './bottle';
import { shotAt } from './course';
import { featherAt, FEATHER_TIME, fingerAt } from './feather';
import { scrapAt, snakeAt } from './shed';
import { weave } from './web';

const cast = createEncounters();

it('keeps the disciple indoors for two seconds after the blast and straightens the roof before he returns', () => {
  const { burst, inside } = ALCHEMY_TIME;
  expect(discipleAt(burst + 1.99)).toBeUndefined();
  expect(discipleAt(burst + 2.01)).toBeDefined();
  expect(roofAt(burst + 2)).not.toEqual(roofAt(0));
  expect(roofAt(inside)).toEqual(roofAt(0));
});

/** Those with which the camera goes. */
const SHOWN = TARGET_IDS.flatMap((id) => {
  const { course }: Encounter = cast[id];
  return course?.shot ? [{ id, shot: course.shot, lasts: course.lasts('untouched'), plunges: course.covers !== undefined }] : [];
});

it('keeps every jump clear of the next drawing on the sheet, where the ape is back on the rock', () => {
  const jumps = Array.from({ length: 9 * 60 }, (_, i) => apeAt(i / 60, -1, 0).cub);
  const airborne = jumps.filter(([, , lift]) => lift > 0);
  // A fractional overshoot at the top of a jump double-exposes the standing figure.
  expect(Math.max(...airborne.map(([pose]) => pose))).toBe(APE.cub.leap);
});

it('lets the crane alight, fold both wings and wait on the sill before the first light', () => {
  const moments = Array.from({ length: Math.ceil(cast.bottle.course.lasts() * 30) }, (_, i) => {
    const t = i / 30;
    return craneAt(t, bottleAt(t, t));
  });
  const landed = moments.findIndex(({ at }) => at[0] === BOTTLE.sill[0] && at[1] === BOTTLE.sill[1]);
  const folded = moments.findIndex(({ fold }) => fold === 1);
  const lit = moments.findIndex(({ lamp }) => lamp > 0);
  expect(landed).toBeGreaterThan(0);
  expect(moments.findIndex(({ fold }) => fold > 0)).toBeGreaterThan(landed);
  expect(folded).toBeGreaterThan(landed);
  expect(lit).toBeGreaterThan(folded);
  expect(moments[lit].at).toEqual(BOTTLE.sill);
});

it('keeps the shaft on the painted fingertip until the rising fingers take it into the palm', () => {
  const { touch, curl, shut } = FEATHER_TIME;
  const { hand, sage } = FEATHER;
  for (let t = touch; t <= (curl + shut) / 2; t += 1 / 60) {
    const { quill: [x, y], grip } = featherAt(100 + t, t, 2);
    const [u, v, radius] = fingerAt(hand.fingers[0], grip)[3];
    const distance = Math.hypot((x - sage.left) / sage.size - u, (y - sage.top) / sage.size - v);
    expect(distance, `at ${t}s`).toBeLessThanOrEqual(radius);
  }
});

it('holds the scrap at the lip on the way back and leaves it on the stones for another visit', () => {
  const lip = (since: number) => {
    const pose = snakeAt(since);
    return pose && scrapAt(0, pose);
  };
  const pulling = snakeAt(3.4);
  expect(lip(3.4)).toMatchObject({ x: pulling?.x, y: pulling?.y });
  expect(lip(6)).toBeUndefined();
  expect(lip(cast.shed.course.lasts() - .2)).toEqual(lip(-1));
});

it('carries the tremor between the crag and the eastern trees along the silk in either direction', () => {
  const { travel } = weave();
  const [west, east] = [PINS[0], PINS[4]];
  const fromWest = travel(webSpot(...west));
  const fromEast = travel(webSpot(...east));
  expect([fromWest[0], fromEast[4]]).toEqual([0, 0]);
  expect(fromWest[4]).toBeGreaterThan(Math.hypot(east[0] - west[0], east[1] - west[1]));
  expect(fromEast[0]).toBeCloseTo(fromWest[4]);
});

describe('what the camera shows of a wonder', () => {
  it.each(SHOWN)('begins and ends in the view of the reader for the $id', ({ shot, lasts }) => {
    expect([0, lasts].map((since) => shotAt(shot, since, 1.6).share)).toEqual([0, 0]);
  });

  // Into what then covers the map it may plunge.
  it.each(SHOWN)('gets there without a jump, and stays for a while for the $id', ({ shot, lasts, plunges }) => {
    const shares = Array.from({ length: Math.ceil(lasts * 60) }, (_, frame) => shotAt(shot, frame / 60, 1.6).share);
    expect(Math.max(...shares.slice(1).map((share, index) => Math.abs(share - shares[index])))).toBeLessThan(plunges ? .045 : .03);
    expect(shares.filter((share) => share === 1).length).toBeGreaterThan(100);
  });

  it.each(SHOWN)('is where the $id lies when it goes there', ({ id, shot }) => {
    expect(overlap(shot.view(shot.times[0], 1.6).bounds, TARGETS[id].bounds)).toBe(true);
  });

  // Up close a small scene would show how it is made. It stays where the reader has found it.
  it.each(SHOWN.filter(({ shot }) => !shot.paint))('is a stretch of land and no detail for the $id, which has no painting of its own', ({ shot, lasts }) => {
    const across = Array.from({ length: Math.ceil(lasts * 10) }, (_, step) => { const [west, , east] = shot.view(step / 10, 1.6).bounds; return east - west; });
    expect(Math.min(...across)).toBeGreaterThan(200);
  });
});
