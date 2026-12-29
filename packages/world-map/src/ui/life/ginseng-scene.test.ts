import { describe, expect, it } from 'vitest';
import { CASTS, RINGS, ROOT_SHEET } from '../art/ginseng';
import { HOLDS } from '../art/ginseng-holds';
import { createStone, roomUnder, type Turn } from './ginseng';
import { sceneAt, type Scene } from './ginseng-scene';

const { runs, grid } = ROOT_SHEET;
const FRAME = 1 / 60;
/** How high the stalk ends over the soles in a drawing. */
const EACH = HOLDS.length / (2 * grid[0] * grid[1]);
const stalk = (drawing: number) => HOLDS[drawing * EACH + 1] / 100;

const far = (a?: readonly [number, number], b?: readonly [number, number]) => a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
type Hold = readonly [from: number, to: number, gently?: boolean];
/** What is seen in every frame after a second of a visit in which the stone is up from one second to another, each time that it is, and then dropped or set down gently. */
function visitFrom(begins: number, ...holds: readonly Hold[]) {
  const stone = createStone();
  const frames: (Scene & { time: number; turn: Turn; dropped: number })[] = [];
  for (let time = 0, next = 0; time < stone.course.lasts() || next < holds.length; time += FRAME) {
    const [from, to, gently = false] = holds[next] ?? [Infinity, Infinity];
    if (time >= from && time - FRAME < from) stone.press({ since: time, held: true });
    if (time >= to) {
      stone.loosen(!gently, time);
      next += 1;
    }
    if (time <= begins) continue;
    const story = stone.story();
    const lift = story.lifts.at(-1);
    frames.push({ ...sceneAt(story, time, 40 + time), time, turn: lift?.turn ?? story.turn, dropped: lift?.let === undefined ? -1 : time - lift.let });
  }
  return frames;
}
const visit = (...holds: readonly Hold[]) => visitFrom(-1, ...holds);
const long = visit([0, 9], [20, 29], [40, 49], [62, 71], [86, 90]);
/** Only the fourth time, when the stone is up for so many seconds. */
const fourth = (held: number, gently = false) => visitFrom(51.5, [0, 5], [15, 20], [32, 37], [52, 52 + held, gently]);

describe('the spirit under the stone', () => {
  it('has a cell for every drawing that it ever shows', () => {
    const counted = Object.values(runs).reduce((sum, { count }) => sum + count, 0);
    expect(counted).toBeLessThanOrEqual(2 * grid[0] * grid[1]);
    expect(EACH).toBe(7);
    const shown = new Set(long.flatMap(({ root }) => root ? [root.drawing] : []));
    for (const drawing of shown) {
      expect(Number.isInteger(drawing) && drawing >= 0 && drawing < counted, `drawing ${drawing}`).toBe(true);
      expect(drawing >= runs.spare.from && drawing < runs.spare.from + runs.spare.count).toBe(false);
    }
  });

  it('is never cut through by the stone, however soon that falls', () => {
    for (const held of [.5, .8, 1.3, 2.1, 3.3, 4.6, 6.2, 9]) {
      for (const { time, slab, root, dropped } of visit([0, held], [20, 20 + held], [40, 40 + held], [62, 62 + held])) {
        if (!root || !slab || dropped < 0) continue;
        expect(stalk(root.drawing) + root.high, `after ${held} seconds, at ${time.toFixed(2)}`).toBeLessThan(roomUnder(slab, -root.at[1]) + .75);
      }
    }
  });

  it('or its pot carries the stone wherever that comes to a stop above the ground', () => {
    const stopped = long.slice(1).filter(({ slab, dropped }, i) => slab && slab.view === undefined && dropped > .3 && slab.at[1] > .3 && Math.abs(slab.at[1] - (long[i].slab?.at[1] ?? 99)) < .04);
    expect(new Set(stopped.map(({ turn }) => turn))).toEqual(new Set([1, 2, 3]));
    for (const { slab, root, pot, time } of stopped) {
      const head = root ? root.high + Math.max(stalk(root.drawing), pot && (slab?.tipped ?? 0) < .5 ? pot.at[1] - root.at[1] + 1.1 : 0) : 0;
      expect(Math.abs(roomUnder(slab, -(root?.at[1] ?? 0)) - head), `at ${time.toFixed(2)}`).toBeLessThan(.75);
    }
  });

  it('takes its leaves and its bump along when it goes under', () => {
    for (const { root, leaves, bump, time } of long) {
      if (!root) continue;
      for (const [, low] of [...leaves.map(({ base }) => base), ...(bump ? [bump.at] : [])]) expect(low - root.at[1], `at ${time.toFixed(2)}`).toBeGreaterThan(-1.9);
    }
  });

  it('is gone when the stone lies there, and has both leaves out again before anything else happens', () => {
    const lying = long.filter(({ slab, dropped }) => slab?.at[1] === 0 && dropped > 0);
    expect(lying.length).toBeGreaterThan(100);
    expect(lying.filter(({ root }) => root)).toEqual([]);
    for (const [from, lifted] of [[9, 20], [29, 40], [49, 62], [71, 86]]) {
      const after = long.filter(({ time }) => time > from && time < lifted - .1);
      const counts = after.filter(({ root, slab }) => !root && slab?.at[1] === 0).map(({ leaves }) => leaves.length);
      // Nobody, then one, then the other.
      expect([...new Set(counts)]).toEqual([0, 1, 2]);
    }
  });

  it('answers in turn with a berry, a bump, a pot and a charm, and leaves the pot beside the stone in between', () => {
    const inTurn = (turn: Turn, before = 86) => long.filter((frame) => frame.turn === turn && frame.time < before && frame.root);
    expect(inTurn(0).some(({ bump, pot, charm }) => bump ?? pot ?? charm)).toBe(false);
    expect(inTurn(1).every(({ bump, root }) => bump ?? (root && stalk(root.drawing) + root.high < -.7))).toBe(true);
    expect(inTurn(2).some(({ pot }) => pot && pot.at[1] > 2)).toBe(true);
    expect(inTurn(3).some(({ charm }) => charm)).toBe(true);
    expect(long.filter(({ flash }) => flash).every(({ turn }) => turn === 3)).toBe(true);
    const between = long.filter(({ time }) => time > 58 && time < 61.9);
    expect(between.every(({ pot }) => pot && pot.at[0] < -4)).toBe(true);
    // Then it goes down in the pool, and all begins without one.
    expect(long.some(({ pot, time }) => pot?.sunk !== undefined && time > 75)).toBe(true);
    expect(long.filter(({ time }) => time > 79 && time < 85.9).some(({ pot }) => pot)).toBe(false);
  });

  it.each([1.25, 1.9, 2.4, 2.9, 3.6, 4.1])('has the pot on its head and the charm on that in time, even if the stone falls after %s seconds', (held) => {
    const frames = fourth(held);
    frames.slice(1).forEach(({ time, pot, charm }, i) => {
      expect(far(pot?.at, frames[i].pot?.at), `the pot at ${time.toFixed(2)}`).toBeLessThan(1.3);
      expect(far(charm?.at, frames[i].charm?.at), `the charm at ${time.toFixed(2)}`).toBeLessThan(2.3);
    });
    const { root, pot, charm } = frames.find(({ flash }) => flash)!;
    expect(far(pot?.at, [root!.at[0], root!.at[1] + root!.high + stalk(root!.drawing)])).toBeLessThan(.5);
    expect(far(charm?.at, pot?.at)).toBeLessThan(1.2);
  });

  it.each([.8, 2.8, 5])('has the pot beside the stone again after that was set down gently, %s seconds after the lift', (held) => {
    const frames = fourth(held, true);
    frames.slice(1).forEach(({ time, pot }, i) => {
      expect(pot, `at ${time.toFixed(2)}`).toBeDefined();
      expect(far(pot?.at, frames[i].pot?.at), `at ${time.toFixed(2)}`).toBeLessThan(1);
    });
    expect(far(frames.at(-1)?.pot?.at, frames[0].pot?.at)).toBeLessThan(.02);
    expect(frames.some(({ flash }) => flash)).toBe(false);
  });

  it('has its hands before the charm and the pot for as long as it holds them, and a berry only once', () => {
    const { charm: papers, don, berry, toss, peek } = runs;
    const within = (drawing: number, { from, count }: Readonly<{ from: number; count: number }>, first = 0, last = count - 1) => drawing >= from + first && drawing <= from + last;
    for (const { root, hands, pot, berries, turn, time } of long) {
      const at = `at ${time.toFixed(2)}`;
      // While it heaves the pot up its own arms are behind that.
      const heaves = turn === 3 && root !== undefined && [peek.from + 12, berry.from + 2].includes(root.drawing);
      expect(hands !== undefined, at).toBe(root !== undefined && (heaves || within(root.drawing, papers) || within(root.drawing, don, 1)));
      if (heaves) expect(pot!.at[1] - hands!.at[1], at).toBeCloseTo(.7, 1);
      // What is painted into the hands is not drawn beside them as well.
      expect(berries.some(({ painted }) => painted), at).toBe(root !== undefined && (within(root.drawing, berry, 3) || within(root.drawing, toss, 0, 1)));
    }
    const cells = new Set(long.flatMap(({ hands }) => hands ? [hands.cell] : []));
    expect([...cells].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('lets the berry roll on while nothing else moves', () => {
    // From the last of the dust until the first leaf is out.
    const silent = long.filter(({ time }) => time > 9.8 && time < 10.4);
    const rolled = silent.map(({ berries }) => berries[0].at[0]);
    expect(silent.every(({ leaves, slab }) => leaves.length === 0 && (slab?.at[1] ?? 1) < .002)).toBe(true);
    rolled.slice(1).forEach((x, i) => { expect(x).toBeGreaterThan(rolled[i]); });
  });

  it('never lets anything leap from one frame to the next', () => {
    long.slice(1).forEach((now, i) => {
      const before = long[i];
      if (now.turn !== before.turn) return;
      const at = `at ${now.time.toFixed(2)}`;
      // On its head the pot goes along with every drawing, and down with that under the stone.
      expect(far(now.pot?.at, before.pot?.at), `the pot ${at}`).toBeLessThan(1);
      expect(far(now.slab?.at, before.slab?.at), `the stone ${at}`).toBeLessThan(3.4);
      if (now.leaves.length === 2 && before.leaves.length === 2 && now.slab?.at[1] !== 0) {
        expect(Math.abs(now.leaves[0].angle - before.leaves[0].angle), `a leaf ${at}`).toBeLessThan(.75);
      }
      // Its farthest way is from the wound-up hands to those that throw it, one drawing later.
      if (now.berries.length === before.berries.length) expect(far(now.berries.at(-1)?.at, before.berries.at(-1)?.at), `the berry ${at}`).toBeLessThan(1.45);
    });
  });

  it('never needs more shadows or rings than the shore can show', () => {
    expect(Math.max(...long.map(({ berries, rings }) => Math.max(berries.length + 3 - CASTS, rings.length - RINGS)))).toBeLessThanOrEqual(0);
  });

  it('shows the same at a moment, whatever was asked for before', () => {
    const stone = createStone();
    stone.press({ since: 0, held: true });
    const story = stone.story();
    const first = sceneAt(story, 7.321, 50);
    for (const other of [2, 40, .1]) sceneAt(story, other, 9);
    expect(sceneAt(story, 7.321, 50)).toEqual(first);
  });
});
