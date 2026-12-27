import { describe, expect, it } from 'vitest';
import { MOST_SWELLS, SCENES, SWELLS, type Land } from '../art/deer';
import { FILMS, FRAMES_A_SECOND } from '../art/films';
import { SITES } from '../art/sites';
import { actOf, along, breathAt, breathesIn, DARKENS, DAWNS, DEER_COURSE, duskOf, filmsOf, FRAMED, goesByChanged, HANDS_OVER, landUnder, opensOf, quakeOf, shedsFor, STANDS, swellsOf, wakesFor, type Act, type Awake } from './deer';

const LANDS: readonly Land[] = ['untouched', 'changed'];
/** Every frame of a screen while it is awake, from the land on which it was woken. */
const frames = (from: Land): readonly Awake[] => Array.from({ length: Math.ceil(wakesFor(from) * 60) }, (_, frame) => ({ since: frame / 60, from }));
/** The largest step from one frame to the next. */
const steps = (values: readonly number[]) => Math.max(...values.slice(1).map((value, index) => Math.abs(value - values[index])));

describe('what happens once it is woken', () => {
  it.each([
    ['untouched', ['darkens', 'rise', 'stands', 'lie', 'dawns']],
    ['changed', ['darkens', 'wake', 'stands', 'lie', 'dawns']],
  ] as const)('goes on in order from the %s land, each for its own time', (from, order) => {
    const acts = frames(from).map((awake) => actOf(awake));
    expect([...new Set(acts.map((act) => act?.name))]).toEqual(order);
    expect(wakesFor(from)).toBeCloseTo(DARKENS + SCENES[order[1]] + STANDS + SCENES.lie + DAWNS);
    expect(actOf({ since: wakesFor(from), from })).toBeUndefined();
  });

  it('shows the new land only once the beast lies on it', () => {
    const lands = frames('untouched').map((awake) => [actOf(awake)?.name === 'dawns', landUnder(awake)] as const);
    for (const [dawns, land] of lands) expect(land).toBe(dawns ? 'changed' : 'untouched');
    // Where it has slept it lies until a film has taken its place, which is before anything moves.
    const changed = frames('changed').filter((awake) => landUnder(awake) === 'changed').map(actOf);
    expect(new Set(changed.map((act) => act?.name))).toEqual(new Set(['darkens', 'wake', 'dawns']));
    expect(Math.max(...changed.map((act) => (act?.name === 'wake' ? act.time : 0)))).toBeCloseTo(2 * HANDS_OVER, 1);
  });

  it.each(LANDS)('never jumps from one frame to the next on the %s land', (from) => {
    const all = frames(from);
    for (const [what, most, of] of [['the dark', 0.05, ({ act }) => duskOf(act)], ['the eye', 0.2, ({ act }) => opensOf(act)], ['the haze', 0.05, ({ awake }) => goesByChanged(awake)], ['the breath', 0.06, ({ act }) => breathesIn(act)]] satisfies [string, number, (at: { act: Act | undefined; awake: Awake }) => number][]) {
      const values = all.map((awake) => of({ awake, act: actOf(awake) }));
      expect(steps(values), what).toBeLessThan(most);
      expect(Math.min(...values), what).toBeGreaterThanOrEqual(0);
      expect(Math.max(...values), what).toBeLessThanOrEqual(1);
    }
  });

  it.each(LANDS)('ends as calmly as it began on the %s land', (from) => {
    const [first, last] = [{ since: 0, from }, { since: wakesFor(from) - 1e-6, from }];
    for (const awake of [first, last]) {
      expect(duskOf(actOf(awake))).toBeCloseTo(0);
      expect(breathesIn(actOf(awake))).toBeCloseTo(1);
      expect(quakeOf(actOf(awake))).toBeCloseTo(0);
    }
    expect(goesByChanged(last)).toBe(1);
  });
});

describe('the films that show it', () => {
  it.each(LANDS)('are known a while before they begin, and each goes on as time does, from the %s land', (from) => {
    const all = frames(from).map((awake) => new Map(filmsOf(awake).map(({ film, at }) => [film, at])));
    for (const [index, films] of all.slice(1).entries()) {
      for (const [film, at] of films) {
        const before = all[index].get(film);
        // Time stands still for one that rests on its first or its last picture.
        if (before !== undefined) expect(at, `${film} in frame ${index + 1}`).toBeGreaterThanOrEqual(before);
        if (before !== undefined) expect(at - before, `${film} in frame ${index + 1}`).toBeLessThan(1 / 60 + 1e-6);
        if (before === undefined && index > 0) expect(at, `${film} in frame ${index + 1}`).toBeLessThan(-0.6);
        expect(at).toBeLessThanOrEqual(FILMS[film].frames / FRAMES_A_SECOND);
      }
    }
  });

  it.each(LANDS)('never come or go at once from the %s land', (from) => {
    const opacities = frames(from).map((awake) => new Map(filmsOf(awake).filter(({ at }) => at >= 0).map(({ film, opacity }) => [film, opacity])));
    // The very first one is there under the dark, and what breaks out of the ground is there at once.
    const rises = frames(from).findIndex((awake) => actOf(awake)?.name !== 'darkens');
    for (const [index, films] of opacities.slice(rises + 1).entries()) {
      for (const film of new Set([...films.keys(), ...opacities[rises + index].keys()])) expect(Math.abs((films.get(film) ?? 0) - (opacities[rises + index].get(film) ?? 0)), `${film} in frame ${rises + index + 1}`).toBeLessThan(0.2);
    }
  });
});

describe('along', () => {
  const keys = [[0, 0], [1, 10], [2, 10], [4, 60], [5, 20]] as const;

  it('goes through its keys and never beyond them', () => {
    for (const [time, value] of keys) expect(along(keys, time)).toBeCloseTo(value);
    const values = Array.from({ length: 601 }, (_, step) => along(keys, step / 100 - 0.5));
    expect(Math.min(...values)).toBe(0);
    expect(Math.max(...values)).toBe(60);
    for (let time = 1; time <= 2; time += 0.1) expect(along(keys, time)).toBeCloseTo(10);
  });
});

describe('the ground around it', () => {
  const lifts = (name: keyof typeof SWELLS, time: number) => swellsOf({ name, time }).lifts;
  const over = (name: keyof typeof SWELLS) => Array.from({ length: 80 }, (_, tenth) => lifts(name, tenth / 10)).flat();

  it.each(['rise', 'lie', 'wake'] as const)('moves in the scene %s, and lies flat before and after', (name) => {
    expect(SWELLS[name].length).toBeLessThanOrEqual(MOST_SWELLS);
    expect(lifts(name, 0)).toEqual(Array.from({ length: MOST_SWELLS }, () => 0));
    expect(Math.max(...over(name).map(Math.abs))).toBeGreaterThan(5);
    expect(Math.max(...lifts(name, SCENES[name]).map(Math.abs))).toBeCloseTo(0);
  });

  it('swells high before the beast breaks through, and gives way under its weight', () => {
    expect(Math.max(...over('rise'))).toBeGreaterThan(50);
    expect(Math.min(...over('lie'))).toBeLessThan(-8);
  });

  it('is told to the scene in as many numbers whatever goes on', () => {
    for (const act of [undefined, { name: 'darkens', time: 0.5 }, { name: 'rise', time: 3 }, { name: 'lie', time: 3 }] as const) {
      const { swells, lifts } = swellsOf(act);
      expect([swells.length, lifts.length]).toEqual([MOST_SWELLS * 4, MOST_SWELLS]);
      // What is not lifted at all still divides by its reach.
      for (let at = 2; at < swells.length; at += 4) expect(Math.min(swells[at], swells[at + 1])).toBeGreaterThan(0);
    }
  });

  it('shakes all that the camera shows of it, and nothing in the lands beyond', () => {
    const [west, south, east, north] = FRAMED;
    const shaken = (spot: readonly [number, number]) => DEER_COURSE.quake(DARKENS + 4.8, 'untouched', spot);
    for (const corner of [[west, south], [east, south], [west, north], [east, north]] as const) expect(shaken(corner)).toBeGreaterThan(1);
    for (const id of ['luoyang', 'kunlun', 'jiankang'] as const) expect(shaken([SITES[id].view[0], SITES[id].view[1]]), id).toBe(0);
  });

  it('shakes hardest as its foot comes down', () => {
    const quakes = Array.from({ length: 104 }, (_, tenth) => quakeOf({ name: 'rise', time: tenth / 10 }));
    expect(quakes.indexOf(Math.max(...quakes))).toBe(48);
  });
});

it('opens its eye while it stands, blinks as it looks out, and shuts it before it lies down', () => {
  const opens = Array.from({ length: STANDS * 60 }, (_, frame) => opensOf({ name: 'stands', time: frame / 60 }));
  expect([opens[0], opens.at(-1)?.toFixed(1)]).toEqual([0, '0.0']);
  const [wide, blink] = [opens[180], Math.min(...opens.slice(180, 300))];
  expect(wide).toBe(1);
  expect(blink).toBeLessThan(0.1);
});

it('sheds its pollen as it shakes its crown for the first time, and later once it stands', () => {
  expect(actOf({ since: shedsBegin('untouched'), from: 'untouched' })?.name).toBe('rise');
  expect(actOf({ since: shedsBegin('changed'), from: 'changed' })?.name).toBe('stands');
});
/** The moment in which the first pollen comes off. */
const shedsBegin = (from: Land) => -shedsFor({ since: 0, from });

it('breathes evenly in its sleep, and never by a jerk', () => {
  const breaths = Array.from({ length: 2400 }, (_, frame) => breathAt(frame / 60));
  expect(Math.min(...breaths)).toBe(0);
  expect(Math.max(...breaths)).toBe(1);
  expect(steps(breaths)).toBeLessThan(0.01);
});
