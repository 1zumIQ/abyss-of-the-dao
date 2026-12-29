import { describe, expect, it } from 'vitest';
import { GOURD_SHEET } from '../art/gourd';
import { PLAY_CELS } from '../art/gourd-cels';
import { GOURD_ENDS, gourdSceneAt } from './gourd';
import { DUCKS, TIME } from './gourd-beast';
import { REEDS, standsAt } from './silver-grass';

const BEAT = 1 / 24;
const waiting = { idle: 0, ducked: 0 } as const;
/** The scene a little after each twenty-fourth of a second. */
const scenes = Array.from({ length: Math.floor(GOURD_ENDS / BEAT) }, (_, beat) => ({ seconds: beat * BEAT, ...gourdSceneAt((beat + .01) * BEAT, 100 + beat * BEAT, waiting) }));
type Scene = typeof scenes[number];

/** Stretches of the scene in which something holds. */
function stretches(holds: (scene: Scene) => boolean) {
  const found: Scene[][] = [];
  scenes.forEach((scene, at) => {
    if (!holds(scene)) return;
    if (at === 0 || !holds(scenes[at - 1])) found.push([]);
    found[found.length - 1].push(scene);
  });
  return found;
}
const leanOf = ({ gourd }: Scene) => gourd!.axis[0];
/** The gourd on its round base, and not beside the beast that has taken it: with the beast in it, then with the tamer. */
const [first, second] = stretches(({ gourd, collar, stars }) => gourd !== undefined && gourd.high < .391 && gourd.axis[2] > .8 && stars.length === 0 && collar.length === 0).filter((stretch) => stretch.length > 24);
/** To which side it leans one after the other, and for how many beats it stands upright in between. */
function leansIn(shaken: readonly Scene[]) {
  const [sides, rests]: [number[], number[]] = [[], []];
  let rested = 0;
  for (const lean of shaken.map(leanOf)) {
    if (Math.abs(lean) < .06) rested += 1;
    if (Math.abs(lean) < .3) continue;
    if (sides.length === 0 || rested > 4) sides.push(Math.sign(lean));
    if (sides.length > 1 && rested > 4) rests.push(rested);
    rested = 0;
  }
  return { sides, rests, silence: rested };
}

describe('the gourd at 灵墟宗', () => {
  it('shows every drawing of its sheet and none that is not there', () => {
    const drawings = new Set(scenes.flatMap(({ beast, sleeve }) => [beast?.drawing, sleeve?.drawing]).filter((drawing) => drawing !== undefined));
    const last = Math.max(...Object.values(GOURD_SHEET.play.runs).map(({ from, count }) => from + count));
    expect([...drawings].sort((a, b) => a - b)).toEqual(Array.from({ length: last }, (_, drawing) => drawing));
    expect(PLAY_CELS.boxes).toHaveLength(last);
    const { idle, heed } = GOURD_SHEET.quiet.runs;
    for (const [run, pointed] of [[idle, false], [heed, true]] as const) {
      const waits = new Set(Array.from({ length: 400 }, (_, beat) => gourdSceneAt(undefined, 0, pointed ? { ...waiting, heeded: beat * BEAT } : { ...waiting, idle: beat * BEAT }).beast!.drawing));
      expect(Math.min(...waits)).toBe(run.from);
      expect(Math.max(...waits)).toBe(run.from + run.count - 1);
    }
  });

  it('shakes twice and bursts open in the third, and three times the second time, on the same spot', () => {
    const [once, again] = [leansIn(first), leansIn(second)];
    expect(once.sides).toEqual([-1, 1, -1]);
    expect(again.sides).toEqual([-1, 1, -1]);
    // It stands upright for a while in between, or nobody could count.
    expect(Math.min(...once.rests, ...again.rests)).toBeGreaterThan(8);
    // The first time it still leans over as the stopper flies.
    expect(Math.abs(leanOf(first[first.length - 1]))).toBeGreaterThan(.3);
    const spots = [first, second].map((shaken) => shaken.filter((scene) => leanOf(scene) === 0).map(({ gourd }) => [gourd!.x, gourd!.y]));
    expect(spots[0][0]).toEqual(spots[1][0]);
  });

  it('lets three stars out together, after the longest silence of all', () => {
    const shining = scenes.filter(({ stars }) => stars.length > 0);
    expect(new Set(shining.map(({ stars }) => stars.length))).toEqual(new Set([3]));
    const [once, again] = [leansIn(first), leansIn(second)];
    expect(again.silence).toBeGreaterThan(Math.max(...once.rests, ...again.rests));
  });

  it('pulls to the left first and then the other way', () => {
    const pulls = stretches(({ coils }) => coils !== undefined && coils.out[0] === 0 && coils.out[1] === 1).map(([{ coils, gourd }]) => Math.sign(coils!.to[0] - gourd!.x));
    expect(pulls).toEqual([-1, 1]);
  });

  it('takes in the grass, then the sleeve and last of all the hat', () => {
    const [, pull] = stretches(({ sleeve }) => sleeve !== undefined);
    const sticks = scenes.find(({ gourd }) => gourd?.hatted)!;
    // The first blade is gone, then the sleeve, and the hat has only begun to fly by then.
    const cropped = scenes.find(({ beat }) => REEDS.some((blade) => !standsAt(blade, beat, 0)))!;
    const flies = scenes.find(({ hat }) => hat?.on === 'air')!;
    const emptied = pull[pull.length - 1];
    expect(cropped.seconds).toBeGreaterThan(pull[0].seconds);
    expect(emptied.seconds).toBeGreaterThan(cropped.seconds);
    expect(flies.sleeve).toBeDefined();
    expect(sticks.seconds).toBeGreaterThan(emptied.seconds);
    expect(sticks.hat).toBeUndefined();
  });

  it('shakes the beast in the grass and the grass around it like the gourd that it wears, twice, before the light comes', () => {
    const waits = scenes.filter(({ beat }) => beat > TIME.gone && beat < TIME.flash - 1);
    expect(new Set(waits.map(({ hat, gourd, beast }) => hat?.on === 'beast' && gourd !== undefined && beast !== undefined))).toEqual(new Set([true]));
    // Some have been pulled out.
    const blade = REEDS.filter((one) => one.kind === 'blade' && Math.abs(one.x - DUCKS[0]) > .9 && standsAt(one, waits[0].beat, 0)).reduce((best, one) => Math.abs(one.x - DUCKS[0]) < Math.abs(best.x - DUCKS[0]) ? one : best);
    const still = standsAt(blade, TIME.flash - 2, 0)!.lean;
    // In place of the gourd, whose axis tells the same.
    const { sides, rests, silence } = leansIn(waits.map((scene) => ({ ...scene, gourd: { axis: [1.6 * (standsAt(blade, scene.beat, 0)!.lean - still)] } }) as unknown as Scene));
    expect(sides).toEqual(leansIn(first).sides.slice(0, 2));
    expect(Math.min(...rests)).toBeGreaterThan(8);
    expect(silence).toBeGreaterThan(6);
  });

  it('never lets anything be in two places or skip a step', () => {
    for (const { gourd, hat, seconds } of scenes) expect(gourd?.hatted && hat, `the hat after ${seconds} seconds`).toBeFalsy();
    for (const what of ['beast', 'gourd', 'hat', 'stopper'] as const) {
      scenes.slice(1).forEach((scene, at) => {
        const [before, now] = [scenes[at][what], scene[what]];
        // The fastest is the gourd as it is thrown.
        if (before && now) expect(Math.hypot(now.x - before.x, now.high - before.high), `the ${what} after ${scene.seconds} seconds`).toBeLessThan(.7);
      });
    }
  });

  it('ends as it began, with the beast at its berry and the tamer in the grass', () => {
    const [after, rest] = [gourdSceneAt(GOURD_ENDS, 200, waiting), gourdSceneAt(undefined, 200, waiting)];
    expect(after.cords).toEqual(rest.cords);
    expect([after.berry.x, after.berry.y]).toEqual([rest.berry.x, rest.berry.y]);
    expect([after.beast!.x, after.beast!.y, after.beast!.high]).toEqual([rest.beast!.x, rest.beast!.y, rest.beast!.high]);
    expect(after.hat!.high).toBeCloseTo(rest.hat!.high, 5);
    expect([after.gourd, after.stopper, after.coils]).toEqual([undefined, undefined, undefined]);
  });
});
