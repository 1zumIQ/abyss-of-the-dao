import { describe, expect, it } from 'vitest';
import type { Extent } from '@daoyuan/world-map/atlas';
import { AVATAR, LEFT, MIDDLE, RIGHT, SUNS, SUNS_SHEET, THREE_SUNS, type Sun } from '../art/suns';
import { ARMS_CELS } from '../art/suns-arms-cels';
import { PILGRIM_CELS } from '../art/suns-cels';
import { AVATAR_TIME, createPilgrimage, heavesAt, HIMSELF, MIRRORED, pilgrimAt, sunsAt } from './suns';

const STEP = 1 / 60;
const [SCALE, SADDLE, ELSEWHERE]: [number, Extent, Extent] = [.7, [0, 7000, 1600, 8400], [-600, 7800, 100, 8200]];

/** A visit in which these suns are touched at these seconds, seen at sixty frames a second unless told otherwise. */
function visit(touches: readonly (readonly [at: number, part: number])[], { until = 60, step = STEP, sees = () => true }: { until?: number; step?: number; sees?(since: number): boolean } = {}) {
  const pilgrimage = createPilgrimage();
  const { course, story, press } = pilgrimage;
  const due = [...touches];
  const frames: { since: number; story: ReturnType<typeof story> }[] = [];
  let ended: number | undefined;
  for (let since = 0; since <= until; since += step) {
    for (; due.length && due[0][0] <= since; due.shift()) press({ part: due[0][1], since: frames.length ? due[0][0] : undefined });
    course.visible(sees(since) ? SADDLE : ELSEWHERE, SCALE);
    course.update(since);
    frames.push({ since, story: story() });
    if (since >= course.lasts()) { ended = since; break; }
  }
  return { ...pilgrimage, frames, ended, kinds: story()?.acts.map(({ kind, to }) => `${kind} ${to.sun}`) ?? [] };
}
/** With every visit he first has to come out of the stone. */
const WAKES = `wakes ${MIDDLE}`;
const avatarFrom = ({ frames }: ReturnType<typeof visit>) => frames.find(({ story, since }) => sunsAt(story, since).avatar >= 0)?.since ?? Infinity;

describe('the pilgrim of the three suns', () => {
  it.each([
    [[LEFT, MIDDLE, RIGHT]], [[LEFT, RIGHT, MIDDLE]], [[MIDDLE, LEFT, RIGHT]], [[MIDDLE, RIGHT, LEFT]], [[RIGHT, LEFT, MIDDLE]], [[RIGHT, MIDDLE, LEFT]],
  ] as const)('gets six arms after all three in the order %s, and ends as he was found', (order) => {
    const done = visit(order.map((sun, index) => [index * 6, sun]), { until: 80 });
    expect(done.kinds).toEqual([WAKES, ...order.map((sun) => `praise ${sun}`), `avatar ${MIDDLE}`]);
    expect(done.ended).toBeGreaterThan(avatarFrom(done) + AVATAR_TIME.gone);
    const last = done.frames[done.frames.length - 1];
    const { drawing, east, suns, lights, gilt, glow, dusk, stone } = sunsAt(last.story, last.since);
    const found = sunsAt(undefined, 0);
    expect([drawing, stone, dusk]).toEqual([found.drawing, found.stone, found.dusk]);
    expect(east).toBeCloseTo(found.east);
    expect(suns.flatMap(({ disc, lit, rays, flare }) => [disc, lit, rays, flare])).toEqual(Array.from({ length: 3 }, () => [undefined, 0, 0, 0]).flat());
    expect([lights.map(({ shines }) => shines), gilt, glow]).toEqual([[1, 0, 0], 0, 0]);
  });

  it('counts the left sun once when it is touched twice, so that the six arms come only with the fourth touch', () => {
    const touches = [[0, LEFT], [7, LEFT], [12, RIGHT]] as const;
    const three = visit(touches, { until: 90 });
    expect(three.kinds).toEqual([WAKES, `praise ${LEFT}`, `again ${LEFT}`, `praise ${RIGHT}`]);
    expect(avatarFrom(three)).toBe(Infinity);
    const four = visit([...touches, [20, MIDDLE]], { until: 90 });
    expect(four.kinds).toEqual([...three.kinds, `praise ${MIDDLE}`, `avatar ${MIDDLE}`]);
    expect(avatarFrom(four)).toBeGreaterThan(20);
  });

  it('does not count the pose in which he is found, nor a touch of himself', () => {
    const done = visit([[0, HIMSELF], [5, LEFT], [12, RIGHT]], { until: 60 });
    expect(done.kinds).toEqual([WAKES, `again ${MIDDLE}`, `praise ${LEFT}`, `praise ${RIGHT}`]);
    expect(done.story()?.praised).toEqual([LEFT, RIGHT]);
  });

  it('waits for the next touch however long that takes, and praises all of them in turn when they come at once', () => {
    const slow = visit([[0, LEFT], [400, MIDDLE]], { until: 401, step: .5 });
    expect(slow.kinds).toEqual([WAKES, `praise ${LEFT}`, `praise ${MIDDLE}`]);
    const quick = visit([[0, RIGHT], [.2, LEFT], [.4, LEFT], [.6, MIDDLE], [.8, RIGHT]], { until: 90 });
    expect(quick.kinds).toEqual([WAKES, `praise ${RIGHT}`, `praise ${LEFT}`, `again ${LEFT}`, `praise ${MIDDLE}`, `avatar ${MIDDLE}`]);
  });

  it('answers each touch with light at once, but only goes on to the next sun when the reader is back with him', () => {
    const away = visit([[0, LEFT], [6, RIGHT]], { until: 40, sees: (since) => since < 5 || since > 30 });
    const { story, since } = away.frames.find((frame) => frame.since > 7) ?? away.frames[0];
    expect(sunsAt(story, since).suns[RIGHT].lit).toBeGreaterThan(.5);
    expect(away.story()?.acts[2].begins).toBeCloseTo(30, 1);
  });

  it('does nothing as long as the reader is so far away that he can hardly be seen', () => {
    const { course, press, story } = createPilgrimage();
    press({ part: LEFT });
    const look = (scale: number, from: number) => { for (let since = from; since < from + 5; since += STEP) { course.visible(SADDLE, scale); course.update(since); } return story()?.acts.length; };
    expect([look(.1, 0), look(.2, 5)]).toEqual([0, 2]);
  });

  it('leads the eye to him with light from the touched sun alone, which stays with him until that sun answers', () => {
    const { frames } = visit([[0, LEFT]], { until: 8 });
    const seen = frames.map(({ story, since }) => ({ since, stands: story?.acts.find(({ kind }) => kind === 'praise')?.stands ?? Infinity, sent: sunsAt(story, since).suns.map(({ sent }) => sent) }));
    expect(seen.some(({ sent }) => sent[MIDDLE][1] > 0 || sent[RIGHT][1] > 0)).toBe(false);
    const light = seen.flatMap(({ since, stands, sent: { [LEFT]: [far, amount] } }) => amount > 0 ? [{ since, stands, far, amount }] : []);
    expect(light.map(({ far }) => far)).toEqual(light.map(({ far }) => far).sort((one, other) => one - other));
    expect(light.some(({ far, amount }) => far === 1 && amount === 1)).toBe(true);
    // He has both arms up before the last of it goes.
    const { since: ends, stands } = light[light.length - 1];
    expect([ends > stands, ends < stands + 2]).toEqual([true, true]);
    expect(light[light.length - 1].since - light[0].since).toBeCloseTo((light.length - 1) * STEP);
  });

  it('lets the light swing between the two suns that call him while he cannot choose, and die before he is lost in thought', () => {
    const { frames, story } = visit([[0, LEFT], [6.6, RIGHT], [13.4, MIDDLE]], { until: 40 });
    const { begins, muses = Infinity } = story()!.acts.find(({ kind }) => kind === 'avatar')!;
    const calls = frames.filter(({ since }) => since >= begins).map(({ story, since }) => ({ since, amounts: sunsAt(story, since).suns.map(({ sent: [far, amount] }) => far === 1 ? amount : 0) }));
    const brightest = calls.flatMap(({ amounts }) => Math.max(...amounts) > .5 ? [amounts.indexOf(Math.max(...amounts))] : []);
    expect(brightest.filter((sun, index) => sun !== brightest[index - 1])).toEqual([LEFT, RIGHT, LEFT, RIGHT]);
    expect(calls.filter(({ since }) => since > muses - .5).every(({ amounts }) => amounts[LEFT] === 0 && amounts[RIGHT] === 0)).toBe(true);
  });

  it.each([[LEFT], [RIGHT], [MIDDLE]] as const)('wakes him in the light of sun %i, which was touched, before he can throw a shadow', (sun) => {
    const { frames } = visit([[0, sun]], { until: 3 });
    const { lights } = sunsAt(frames[Math.round(1.4 / STEP)].story, 1.4);
    expect(lights.map(({ shines }) => Math.round(shines))).toEqual([MIDDLE, LEFT, RIGHT].map((own) => Number(own === sun)));
  });

  it('looks back at the sun that he leaves only once he has praised another', () => {
    const { glance: { from, count } } = SUNS_SHEET.runs;
    const looks = (touches: readonly (readonly [number, Sun])[], after: number) => visit(touches, { until: 14 }).frames
      .some(({ story, since }) => { const own = pilgrimAt(story, since).drawing % MIRRORED; return since > after && own >= from && own < from + count; });
    expect(looks([[0, LEFT]], 0)).toBe(false);
    expect(looks([[0, LEFT], [7, RIGHT]], 7)).toBe(true);
    expect(looks([[0, LEFT], [7, LEFT]], 7)).toBe(false);
  });

  it('never leaves the saddle, only gets on with a new drawing and has a cell for each of them', () => {
    const { runs } = SUNS_SHEET;
    const count = Object.values(runs).reduce((sum, run) => sum + run.count, 0);
    expect(PILGRIM_CELS.boxes).toHaveLength(count);
    for (const order of [[LEFT, RIGHT, MIDDLE], [RIGHT, MIDDLE, LEFT], [MIDDLE, LEFT, RIGHT]] as const) {
      const seen = visit(order.map((sun, index) => [index * 8, sun]), { until: 80 }).frames.map(({ story, since }) => pilgrimAt(story, since));
      expect(Math.max(...seen.map(({ east }) => Math.abs(east)))).toBeCloseTo(SUNS.aside);
      const moves = seen.slice(1).map((now, index) => ({ far: Math.abs(now.east - seen[index].east), stays: now.drawing === seen[index].drawing }));
      expect(Math.max(...moves.map(({ far }) => far))).toBeLessThan(SUNS.height / 12);
      expect(moves.filter(({ far, stays }) => stays && far > 0)).toEqual([]);
      expect(seen.every(({ drawing }) => Number.isInteger(drawing) && drawing % MIRRORED < count)).toBe(true);
    }
  });

  it('shows the same second alike at any frame rate, and never lets the light jump', () => {
    const touches = [[0, LEFT], [3.1, RIGHT], [9.3, RIGHT], [12.2, MIDDLE]] as const;
    const [fine, coarse] = [STEP, STEP * 4].map((step) => visit(touches, { until: 70, step }));
    const numbers = ({ suns, lights, gilt, glow, fire, dusk, stone }: ReturnType<typeof sunsAt>) => [...suns.flatMap(({ disc = [2, 0], lit, rays, flare, sent }) => [Math.hypot(...disc), lit, rays, flare, sent[1]]), ...lights.map(({ shines }) => shines), gilt, glow, ...fire, dusk, stone];
    // By then either has begun all that there was to do.
    for (const since of [2, 6, 11, 17, 21, 26, 31, 36, 41]) expect(numbers(sunsAt(coarse.story(), since)), `second ${since}`).toEqual(numbers(sunsAt(fine.story(), since)));
    const seen = fine.frames.map(({ story, since }) => numbers(sunsAt(story, since)));
    for (const [index, now] of seen.slice(1).entries()) expect(Math.max(...now.map((value, at) => Math.abs(value - seen[index][at]))), `frame ${index}`).toBeLessThan(.12);
  });

  it('does not flicker under a finger that taps one sun again and again', () => {
    const { frames } = visit(Array.from({ length: 40 }, (_, tap) => [tap * .15, LEFT] as const), { until: 9 });
    const amounts = frames.map(({ story, since }) => sunsAt(story, since).suns[LEFT].sent[1]);
    expect(amounts.filter((amount, at) => amount > 0 && !amounts[at - 1]).length).toBeLessThanOrEqual(3);
    expect(Math.max(...amounts.slice(1).map((amount, at) => Math.abs(amount - amounts[at])))).toBeLessThan(.12);
  });

  it('finds each sun and the pilgrim under the pointer, and leaves the land between them to the map', () => {
    const { part } = createPilgrimage();
    for (const [index, [east, north, radius]] of THREE_SUNS.entries()) {
      expect(Math.floor(part([east, north], SCALE, 0))).toBe(index);
      expect(part([east, north + radius * .9], SCALE, 0) - index).toBeCloseTo(.25, 2);
      expect(part([east + radius * 1.4, north], SCALE, 0)).toBe(-1);
    }
    expect(part([400, 7950], SCALE, 0)).toBe(-1);
  });

  it('can be found in the mist only by his hands, and by all of him once it has parted', () => {
    const [hands, boots] = [[SUNS.foot[0], SUNS.foot[1] + SUNS.height], [SUNS.foot[0], SUNS.foot[1] + 4]] as const;
    expect([hands, boots].map((spot) => createPilgrimage().part(spot, SCALE, 0))).toEqual([HIMSELF, -1]);
    const { part } = visit([[0, MIDDLE]], { until: 1 });
    expect([hands, boots].map((spot) => part(spot, SCALE, 0, 1))).toEqual([HIMSELF, HIMSELF]);
  });

  it('raises the first pair of the golden arms before the others, drawing by drawing', () => {
    const { first, others, all, ends } = AVATAR_TIME;
    const { drawings } = AVATAR.arms;
    expect(ARMS_CELS.boxes).toHaveLength(drawings);
    expect([0, first, others, all, ends].map(heavesAt)).toEqual([0, 0, 14, drawings, drawings]);
    const seen = Array.from({ length: 200 }, (_, frame) => heavesAt(first + frame * STEP));
    expect(new Set(seen.slice(1).map((drawing, index) => drawing - seen[index]))).toEqual(new Set([0, 1]));
  });
});
