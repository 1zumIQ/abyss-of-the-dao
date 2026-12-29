import { describe, expect, it } from 'vitest';
import { CHEST_SHEET } from '../art/chest';
import type { Run } from '../art/runs';
import { CHEST_ENDS, chestAt, quietAt } from './chest';

const { coffer, people, quiet } = CHEST_SHEET;
const BEAT = 1 / 24;
/** The scene a little after each twenty-fourth of a second, with the sister pressed in the middle of a breath of wind. */
const scenes = Array.from({ length: Math.ceil(CHEST_ENDS / BEAT) }, (_, beat) => ({ beat, ...chestAt((beat + .01) * BEAT, 100 + beat * BEAT, 1.7) }));
const among = (drawing: number, ...runs: readonly Run[]) => runs.some(({ from, count }) => drawing >= from && drawing < from + count);
const countOf = (runs: Readonly<Record<string, Run>>) => Object.values(runs).reduce((sum, { count }) => sum + count, 0);

describe('the glutton coffer', () => {
  it('has a cell on its sheets for every drawing that it ever shows', () => {
    const all = [countOf(coffer.runs), countOf(people.runs)];
    for (const { beat, coffer: hung, elder, little } of scenes) {
      const drawings = [[hung, all[0]], [elder?.drawing ?? 0, all[1]], [little?.drawing ?? 0, all[1]]];
      expect(drawings.filter(([drawing, count]) => !Number.isInteger(drawing) || drawing < 0 || drawing >= count), `beat ${beat}`).toEqual([]);
    }
    expect(coffer.grid[0] * coffer.grid[1]).toBeGreaterThanOrEqual(all[0]);
    expect(people.grid[0] * people.grid[1]).toBeGreaterThanOrEqual(all[1]);
    expect(quiet.grid[0] * quiet.grid[1]).toBeGreaterThanOrEqual(countOf(quiet.runs));
  });

  it('shows each sister exactly once at every beat, on her own or in a drawing of the coffer', () => {
    const { gasp, lick, bait, heave, rise } = coffer.runs;
    for (const { beat, coffer: hung, elder, little } of scenes) {
      expect(little === undefined, `the younger one in beat ${beat}`).toBe(!among(hung, gasp, lick, bait));
      expect(elder === undefined, `the elder one in beat ${beat}`).toBe(among(hung, heave, rise));
    }
  });

  it('never lets one of them skip a step', () => {
    for (const who of ['elder', 'little'] as const) {
      scenes.slice(1).forEach((scene, index) => {
        const [before, now] = [scenes[index][who], scene[who]];
        if (!before || !now) return;
        // The fastest is the end of the flight over her sister's head. As she lands, the spot also goes from under her middle to between her seat and her boots.
        expect(Math.hypot(now.x - before.x, now.high - before.high), `${who} in beat ${scene.beat}`).toBeLessThan(.75);
      });
    }
  });

  it('has laid its bait out again by the time the boots swing as before', () => {
    const spots = (coins: ReturnType<typeof quietAt>['coins']) => coins.map(({ at }) => at);
    expect(spots(chestAt(CHEST_ENDS, 100, 0).coins)).toEqual(spots(quietAt(0, 0).coins));
  });

  it('takes every coin back before she lifts the lid', () => {
    const { lift } = coffer.runs;
    const lifted = scenes.filter(({ coffer: hung }) => among(hung, lift)).slice(8);
    expect(lifted.length).toBeGreaterThan(0);
    expect(lifted.flatMap(({ coins }) => coins)).toEqual([]);
  });
});
