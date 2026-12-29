import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { describe, expect, it } from 'vitest';
import { ROAD } from '../art/caravan';
import { HEAP, SLOPES } from '../art/duel';
import { mix } from '../math';
import {
  AHEAD, beatenAt, CLASHES, DUEL_COURSE, DUEL_TIME, GOLD, goldAt, GOLDEN, isBare, isOut, landsAt, LANE, rankAt, ranksOf, RINGS, shownAt, STANDS, STEEL, steelAt, STRUCK_OUT, turnedAt, VOLLEYS, type Pose,
} from './duel';
import { FORD } from './woodcutter';

const FRAMES = Array.from({ length: Math.ceil(DUEL_TIME.ends * 60) + 1 }, (_, frame) => frame / 60);
/** The end of the shaft and the point of a weapon, measured from the top of the heap like everything here. */
function ends({ east, up, tip, lean, near }: Pose, length: number): readonly [Point, Point] {
  const [x, y] = [Math.cos(tip) * Math.cos(lean), Math.sin(tip) * Math.cos(lean)].map((way) => way * length * near);
  return [[east - x * (1 - AHEAD), up - y * (1 - AHEAD)], [east + x * AHEAD, up + y * AHEAD]];
}
function away([x, y]: Point, [[a, b], [c, d]]: readonly [Point, Point]) {
  const share = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)));
  return Math.hypot(x - mix(a, c, share), y - mix(b, d, share));
}
/** All that is in the air or in the ground of the two armouries at a moment. */
const weaponsAt = (since: number) => [
  ...STEEL.map((id) => ({ id, gold: false, at: ends(steelAt(id, since), STANDS[id][3]) })),
  ...GOLD.filter((id) => isOut(id, since)).map((id) => ({ id, gold: true, at: ends(goldAt(id, since), GOLDEN[VOLLEYS[id].like]) })),
];

describe('the duel over the sword heap', () => {
  it('is begun by the gold, which strikes the ground before anything rises against it', () => {
    const shots = GOLD.map((id) => VOLLEYS[id].shoots);
    const struck = GOLD.flatMap((id) => VOLLEYS[id].sticks?.from ?? []);
    const rises = Math.min(...STEEL.map((id) => FRAMES.find((since) => since > landsAt(id) - 99 && Math.hypot(steelAt(id, since).east - STANDS[id][0], steelAt(id, since).up - STANDS[id][1]) > 45) ?? Infinity));
    expect(Math.min(...shots)).toBeLessThan(rises - .3);
    expect(Math.min(...struck)).toBeLessThan(CLASHES[0][1]);
  });

  it('is driven down to the top of the heap by the gold and back up by the steel', () => {
    const [first, second, third, ...later] = CLASHES.slice(0, -1).map(([, at, , up]) => ({ at, up }));
    expect([first.up > second.up, second.up > third.up]).toEqual([true, true]);
    expect(Math.min(...later.map(({ up }) => up))).toBeGreaterThan(third.up);
    expect([third.at < DUEL_TIME.counter, later[0].at > DUEL_TIME.counter]).toEqual([true, true]);
    expect(later.at(-1)?.at).toBe(DUEL_TIME.meets);
  });

  it('has one weapon of each side wherever sparks fly', () => {
    for (const [, at, east, up] of CLASHES) {
      const met = weaponsAt(at).filter((weapon) => away([east, up], weapon.at) < 3);
      expect(met.map(({ gold }) => gold).sort(), `second ${at}: ${met.map(({ id }) => id).join(' and ')}`).toEqual([false, true]);
    }
  });

  it('lets no weapon skip a part of its way', () => {
    for (const since of FRAMES) {
      const before = new Map(weaponsAt(since).map(({ id, at }) => [id, at]));
      for (const { id, at: [, [x, y]] } of weaponsAt(since + 1 / 60)) {
        const last = before.get(id)?.[1];
        // The fastest crosses half the canyon in a quarter of a second, and most of that at the end.
        if (last) expect(Math.hypot(x - last[0], y - last[1]), `${id} at ${since}`).toBeLessThan(20);
      }
    }
  });

  it('puts each of the eight swords back exactly as it was painted', () => {
    for (const id of STEEL) {
      const [east, up, tip] = STANDS[id];
      const home = steelAt(id, landsAt(id));
      expect([home.east, home.up]).toEqual([east, up]);
      for (const [turned, stood] of [[home.tip, tip], [home.roll, 0], [home.lean, 0]]) expect(Math.cos(turned - stood * Math.PI / 180), id).toBeCloseTo(1, 9);
    }
  });

  it('takes a painted sword off its ground only while the drawn one stands in for it', () => {
    for (const id of STEEL) {
      const bare = FRAMES.filter((since) => isBare(id, since));
      expect(bare.length, id).toBeGreaterThan(60);
      expect(bare.filter((since) => shownAt(id, since) < 1), id).toEqual([]);
      expect([0, DUEL_TIME.ends].map((since) => [isBare(id, since), shownAt(id, since)]), id).toEqual([[false, 0], [false, 0]]);
    }
  });

  it('lets gold come out of open rings alone, and shuts the last ring behind the last of it', () => {
    for (const id of GOLD) {
      const { ring, shows, shoots } = VOLLEYS[id];
      const [, , , , opens, shuts] = RINGS[ring];
      expect([opens < shows, shoots < shuts], id).toEqual([true, true]);
    }
    const [last] = GOLD.map((id) => FRAMES.filter((since) => isOut(id, since)).at(-1) ?? 0).sort((a, b) => b - a);
    expect(Math.max(...RINGS.map(([, , , , , shuts]) => shuts))).toBeGreaterThan(last);
  });

  it('hides beaten gold behind the closed part of the heap, all of it at the end and none of it before it comes down', () => {
    const above = ([x, y]: Point) => y - SLOPES.crest[1] + SLOPES.falls * Math.abs(x - SLOPES.crest[0]);
    for (const id of GOLD) {
      const falling = FRAMES.filter((since) => beatenAt(id, since) > .5 && isOut(id, since));
      if (falling.length === 0) continue;
      const [first, last] = [falling[0], falling[falling.length - 1]].map((since) => ends(goldAt(id, since), GOLDEN[VOLLEYS[id].like]).map(above));
      expect(Math.min(...first), id).toBeGreaterThan(0);
      expect(Math.max(...last), id).toBeLessThan(-SLOPES.closed);
    }
  });

  it('strikes rings out as the tide turns and leaves the gap open for the two great weapons', () => {
    expect(STRUCK_OUT.length).toBeGreaterThan(3);
    for (const ring of STRUCK_OUT) expect(RINGS[ring][5]).toBeGreaterThan(DUEL_TIME.counter);
    const open = ranksOf().filter(({ to: [x, y] }) => Math.abs((x - LANE.through[0]) * -LANE.way[1] + (y - LANE.through[1]) * LANE.way[0]) < 12);
    expect(open).toEqual([]);
  });

  it('stops the gears for as long as the two great weapons hold each other', () => {
    const { meets, parts } = DUEL_TIME;
    expect(turnedAt(parts)).toBe(turnedAt(meets));
    expect([turnedAt(meets) > turnedAt(meets - .1), turnedAt(parts + .1) > turnedAt(parts)]).toEqual([true, true]);
  });

  it('shows on an upright phone the top of the heap, the largest ring, every clash and all of the last blow, however close it goes', () => {
    const shape = 390 / 844;
    const shows = (since: number, [east, up]: Point, room: number) => {
      const { bounds: [west, south, right, north] } = DUEL_COURSE.shot.view(since, shape);
      const half = (right - west) / 2;
      return Math.abs(HEAP[0] + east - (west + right) / 2) <= half - room && Math.abs(HEAP[1] + up - (south + north) / 2) <= half / shape - room;
    };
    const [ringEast, ringUp, , , opens, shuts] = RINGS[RINGS.length - 1];
    for (const since of FRAMES.filter((moment) => moment > 2)) {
      expect(shows(since, [0, 0], 20), `the heap at ${since}`).toBe(true);
      if (since > opens && since < shuts) expect(shows(since, [ringEast, ringUp], 10), `the ring at ${since}`).toBe(true);
      if (since > DUEL_TIME.frees && since < landsAt('rusty')) expect(ends(steelAt('rusty', since), STANDS.rusty[3]).every((end) => shows(since, end, 2)), `the last sword at ${since}`).toBe(true);
    }
    for (const [, at, east, up] of CLASHES) expect(shows(at, [east, up], 12), `the clash at ${at}`).toBe(true);
  });

  it('crosses neither the caravan on its road nor the woodcutter at the ford', () => {
    const road: Extent = [ROAD[0] - HEAP[0], ROAD[1] - HEAP[1], ROAD[2] - HEAP[0], ROAD[3] - HEAP[1]];
    const meets = ([x, y]: Point) => (x > road[0] && x < road[2] && y > road[1] && y < road[3]) || Math.hypot(x - FORD[0] + HEAP[0], y - FORD[1] + HEAP[1]) < 12;
    const between = ([[a, b], [c, d]]: readonly [Point, Point]) => [0, .25, .5, .75, 1].map((share): Point => [mix(a, c, share), mix(b, d, share)]);
    for (const since of FRAMES) for (const { id, at } of weaponsAt(since)) expect(between(at).some(meets), `${id} at ${since}`).toBe(false);
    expect(ranksOf().filter((rank) => Array.from({ length: 200 }, (_, step) => step / 199).some((share) => meets(rankAt(rank, share))))).toEqual([]);
  });
});
