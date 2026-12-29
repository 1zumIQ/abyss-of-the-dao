import { describe, expect, it } from 'vitest';
import { EXPLOSION } from '../art/explosion';
import { ACTS, awayFrom, blastAt, craterAt, EXPLODES as T, EXPLOSION_COURSE, HITS, LAID_BARE, waveAt } from './explosion';
import { celOf } from './explosion-drawings';
import { fireAt, MOST_BILLOWS, spillAt } from './explosion-fire';
import { heldAt, onHer, REACH, shownAt, swordAt, waitingAt, windAt } from './explosion-girl';
import { CATCHES, lotusAt } from './explosion-lotus';
import { CUT, cutAt, mirrorAt, sealsAt, shaftAt, threadAt } from './explosion-spell';
import { createStrands, WORN } from './explosion-strands';
import { focusAt, streamsAt } from './explosion-streams';

const BEAT = 1 / 60;
const beats = Array.from({ length: Math.ceil(T.sleeps / BEAT) }, (_, beat) => beat * BEAT);
/** The first moment at which something is so. */
const when = (is: (since: number) => boolean) => beats.find(is) ?? Infinity;
const inOrder = (moments: readonly number[]) => moments.every((moment, index) => index === 0 || moment > moments[index - 1]);
/** How far up the picture the end of her grip is, which tells whether the sword stands, is raised or lies. */
const gripAt = (since: number) => swordAt(since).grip[1];

describe('the explosion', () => {
  it('burns its great seal into the meadow, builds a tower over that from the ground up, and strikes only when all of it is drawn', () => {
    const across = when((since) => (threadAt(since)?.head ?? 0) >= 1);
    const [comes, drawn] = [0, 1].map((lit) => T.seals.map((_, seal) => when((since) => (sealsAt(since)[seal]?.lit ?? -1) >= lit)));
    const strikes = when((since) => shaftAt(since) !== undefined);
    expect(inOrder(comes)).toBe(true);
    // The thread is there before the great seal is drawn, and that before anything hangs over it.
    expect(inOrder([across, drawn[0], comes[1], Math.max(...drawn), T.contracts, strikes])).toBe(true);
    const seals = sealsAt(T.contracts).flatMap((seal) => seal ?? []);
    expect(seals).toHaveLength(T.seals.length);
    expect(inOrder(seals.map(({ y }) => y))).toBe(true);
    // The one on the ground and the crown are wider than all between them, and between these it is as narrow as a waist.
    const wide = seals.map((seal) => seal.wide);
    expect(Math.min(wide[0], wide[wide.length - 1])).toBeGreaterThan(Math.max(...wide.slice(1, -1)));
    expect(Math.min(...wide)).toBeLessThan(wide[0] / 4);
  });

  it('draws all its streams into the middle of the great seal before the tower stands, and nothing is left of them but a spark when everything holds its breath', () => {
    const NUMBERS = 12;
    const headsAt = (since: number) => { const rows = streamsAt(since) ?? new Float32Array(); return Array.from({ length: rows.length / NUMBERS }, (_, stream) => rows.subarray(stream * NUMBERS, (stream + 1) * NUMBERS)); };
    expect(streamsAt(T.gathers - BEAT)).toBeUndefined();
    const [arrived, gone] = [headsAt(T.contracts), headsAt(T.held)];
    expect(arrived.length).toBeGreaterThan(20);
    expect(arrived.every(([, , , , , , , , head, tail]) => head >= 1 && tail === 0)).toBe(true);
    expect(gone.every(([, , , , , , , , , tail]) => tail > .99)).toBe(true);
    // The first of them is there by the time in which the star in the middle lights up.
    const first = when((since) => headsAt(since).some(([, , , , , , , , head]) => head >= 1));
    expect(Math.abs(first - when((since) => focusAt(since) !== undefined))).toBeLessThan(.3);
    expect(focusAt((T.held + T.shaft) / 2)?.wide).toBeLessThan((focusAt(T.held - .1)?.wide ?? 0) / 2);
  });

  it('opens the crater only as far as fire covers it, and has all of its land laid bare while that still burns', () => {
    expect(craterAt(T.bursts)).toBeUndefined();
    const opens = beats.filter((since) => since > T.bursts + .05 && since < LAID_BARE);
    for (const since of opens) {
      const { reach = 0 } = craterAt(since) ?? {};
      // Beyond the crater itself only soot lies on the grass, and dust rolls over that by then.
      if (reach < EXPLOSION.crater) expect(reach, `at ${since}`).toBeLessThan((spillAt(since - T.bursts)?.reach ?? 0) * 1.1);
    }
    expect(craterAt(LAID_BARE)?.reach).toBeGreaterThan(2 * EXPLOSION.crater);
    // It glows until the camera is with her again, and is cold before she sleeps.
    expect(craterAt(T.returns)?.glow).toBeGreaterThan(.4);
    expect(craterAt(T.sleeps)?.glow).toBe(0);
  });

  it('has one light that grows once and then only ever falls', () => {
    const lights = beats.filter((since) => since >= T.shaft).map((since) => Math.max(...blastAt(since).glare));
    const brightest = lights.indexOf(Math.max(...lights));
    expect(lights.slice(1, brightest + 1).every((light, index) => light >= lights[index] - 1e-6)).toBe(true);
    expect(lights.slice(brightest + 1).every((light, index) => light <= lights[brightest + index] + 1e-6)).toBe(true);
  });

  it('leaves nothing of its blast on the land once she lies in the flower', () => {
    expect(blastAt(T.bursts + 1).blast[3]).toBeGreaterThan(.5);
    expect(blastAt(CATCHES)).toEqual(blastAt(undefined));
  });

  it.each([.46, 1.6, 2.4, 3.6])('cuts the land from one edge of a picture to the other that is %f times as wide as high', (aspect) => {
    const seen = beats.filter((since) => since > T.line + .24 && (cutAt(since, aspect)?.shine ?? 0) > .01);
    expect(seen.length).toBeGreaterThan(20);
    for (const since of seen) {
      const { long = 0 } = cutAt(since, aspect) ?? {};
      const [west, , east] = EXPLOSION_COURSE.shot.view(since, aspect).bounds;
      expect(EXPLOSION.impact[0] + long * CUT[0][0], `to the west at ${since}`).toBeLessThan(west);
      expect(EXPLOSION.impact[0] + long * CUT[CUT.length - 1][0], `to the east at ${since}`).toBeGreaterThan(east);
    }
  });

  it('crosses the valley as light first, then as a wave, and reaches her last', () => {
    const river = awayFrom(EXPLOSION.impact, [775, 560]);
    const lit = when((since) => mirrorAt(since).ran >= river);
    const swept = when((since) => waveAt(since) >= river);
    const reached = when((since) => waveAt(since) >= awayFrom(EXPLOSION.impact, EXPLOSION.feet));
    expect(inOrder([lit, swept, reached])).toBe(true);
    // Only then does it tear at what hangs on her, and shake the picture.
    expect(Math.abs(windAt(HITS - .1)[0])).toBeLessThan(Math.abs(windAt(HITS + .1)[0]) / 2);
    expect(EXPLOSION_COURSE.quake(HITS - .1)).toBeLessThan(EXPLOSION_COURSE.quake(HITS + .02) / 2);
  });

  it('never has more billows than its shader takes', () => {
    const most = Math.max(...beats.filter((since) => since > T.bursts && since < T.bursts + 18).flatMap((since) => { const { far, near } = fireAt(since - T.bursts); return [far.count, near.count]; }));
    expect(most).toBeGreaterThan(40);
    expect(most).toBeLessThan(MOST_BILLOWS);
  });
});

describe('苏灿灿', () => {
  it('never lets go of the sword while it is in the air', () => {
    for (const since of beats) {
      const shown = shownAt(since);
      const { sword, hands } = celOf(shown.drawing);
      if (!sword || sword.planted || (since >= ACTS.sword && since < ACTS.raises)) continue;
      const { grip: [x, y], turn } = swordAt(since);
      expect(hands.length, `at ${since}`).toBeGreaterThan(0);
      for (const [u, v] of hands.map((hand) => onHer(shown, hand))) {
        const [along, off] = [(u - x) * Math.cos(turn) + (v - y) * Math.sin(turn), Math.abs((v - y) * Math.cos(turn) - (u - x) * Math.sin(turn))];
        expect(off, `beside it at ${since}`).toBeLessThan(.24);
        expect(along > -.12 && along < REACH / 3, `by its grip at ${since}`).toBe(true);
      }
    }
  });

  it('falls only when the flower is open, and the sword only after she has been caught', () => {
    const open = when((since) => (lotusAt(since)?.open ?? 0) > .9);
    const falls = when((since) => shownAt(since).turn > .3);
    const lies = when((since) => since > CATCHES && gripAt(since) < 1);
    const stands = when((since) => since > ACTS.raises && gripAt(since) > 1.6);
    expect(inOrder([open, falls, CATCHES, lies, stands])).toBe(true);
    // It opens beside her and has come to meet her by the time she is down.
    const down = CATCHES - BEAT;
    const [before, after] = [ACTS.topples, down].map((since) => lotusAt(since)?.at[0] ?? NaN);
    const [head, heels] = [2.2, 0].map((up) => onHer(shownAt(down), [0, up])[0]);
    expect(before).toBeLessThan(head);
    expect(after > head && after < heels).toBe(true);
  });

  it('goes back to how she waits, and so does the sword', () => {
    expect(shownAt(T.sleeps)).toEqual({ drawing: waitingAt(0), x: 0, y: 0, turn: 0, down: false });
    expect(swordAt(T.sleeps)).toEqual(swordAt(0));
    expect(lotusAt(T.sleeps)).toBeUndefined();
  });

  it('never leaps: between two frames her feet go no farther than a step', () => {
    for (const since of beats.slice(1)) expect(Math.abs(shownAt(since).x - shownAt(since - BEAT).x), `at ${since}`).toBeLessThan(.33);
  });

  it('wears hair that falls the same way however often it is looked at', () => {
    const [often, once] = [0, 1].map(() => createStrands(WORN.hair, heldAt, windAt));
    for (const since of beats.filter((moment) => moment < 2)) often.at(since);
    expect([...often.at(2)[0]]).toEqual([...once.at(2)[0]]);
    // A look back in time goes the whole way anew.
    once.at(9);
    expect([...once.at(2)[0]]).toEqual([...often.at(2)[0]]);
  });

  it('lies on her hair, and has it hang down behind her by the time she sits', () => {
    const strands = createStrands(WORN.hair, heldAt, windAt);
    /** From where the longest lock is tied to its tip. */
    const lockAt = (since: number) => { const [lock] = strands.at(since); return [lock[lock.length - 2] - lock[0], lock[lock.length - 1] - lock[1]]; };
    const [along, down] = lockAt(ACTS.rises - .1);
    expect(Math.abs(along)).toBeGreaterThan(1.5 * Math.abs(down));
    const [aside, hangs] = lockAt(ACTS.rises + .7);
    expect(-hangs).toBeGreaterThan(5 * Math.abs(aside));
  });

  it('looks at a pointer, and shows what she is about to do', () => {
    const waits = new Set(beats.map((clock) => waitingAt(clock * 4)));
    expect(waits.size).toBeGreaterThan(5);
    expect(waits.has(waitingAt(3, .1))).toBe(false);
    expect(waitingAt(3, .1)).not.toBe(waitingAt(3, 1));
  });
});
