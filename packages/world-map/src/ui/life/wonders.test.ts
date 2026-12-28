import { describe, expect, it } from 'vitest';
import { APE } from '../art/ape';
import { BOTTLE } from '../art/bottle';
import { TARGET_IDS, TARGETS } from '../art/encounters';
import { FEATHER } from '../art/feather';
import { overlap, type Land } from '../art/ground';
import { changesLand } from '../art/lands';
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

/** Exercise the shots over fixed targets on each land they can show. */
const LANDS = TARGET_IDS.flatMap((id) => {
  const { course }: Encounter = cast[id];
  if (!course) return [];
  const lands: Land[] = changesLand(id) ? ['untouched', 'changed'] : ['untouched'];
  return lands.map((land) => [id, land, course] as const);
});
const SHOWN = LANDS.filter(([, land, course]) => shotAt(course, 0, land, 1.6));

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
  it('is nothing where that stays with the reader, such as over the dragon, and over the host once that lies bare', () => {
    const shown = SHOWN.map(([id, land]) => `${id} ${land}`);
    expect(LANDS.map(([id, land]) => `${id} ${land}`).filter((one) => !shown.includes(one))).toEqual(['dragon untouched', 'army changed', 'moons untouched', 'rabbit untouched']);
  });

  it.each(SHOWN)('begins and ends in the view of the reader for the %s from the %s land', (_id, land, course) => {
    const [first, last] = [0, course.lasts(land)].map((since) => shotAt(course, since, land, 1.6)?.share);
    expect(first).toBe(0);
    expect(last).toBe(0);
  });

  it.each(SHOWN)('gets there without a jump, and stays for a while for the %s from the %s land', (_id, land, course) => {
    const shares = Array.from({ length: Math.ceil(course.lasts(land) * 60) }, (_, frame) => shotAt(course, frame / 60, land, 1.6)?.share ?? NaN);
    expect(Math.max(...shares.slice(1).map((share, index) => Math.abs(share - shares[index])))).toBeLessThan(0.03);
    expect(shares.filter((share) => share === 1).length).toBeGreaterThan(300);
  });

  it.each(SHOWN)('is where the %s lies when it goes there, on the %s land', (id, land, course) => {
    const { bounds } = shotAt(course, 0, land, 1.6) ?? {};
    expect(bounds && overlap(bounds, TARGETS[id].bounds)).toBe(true);
  });
});
