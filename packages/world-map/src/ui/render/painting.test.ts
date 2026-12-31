import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { createSurroundings } from '../../../testing/map';
import { changedBy } from '../art/lands';
import type { Recording } from './device';
import type { Drawing } from './encounter';
import { createEncounters } from './encounters';
import { createPainting } from './painting';

const SIZE = { width: 1200, height: 800, ratio: 1 };
/** Over the frozen sun, where nothing that was cut out moves over the ground. */
const VIEW = { east: -1632, north: 3085, scale: 8 };

describe('createPainting', () => {
  const life = { current: createLifetime(liveRunner) };
  beforeEach(() => { life.current = createLifetime(liveRunner); });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  /** Paints the map with a login of which only this is known, and says of each frame what reached the graphics card. */
  function begin(login: Drawing = {}) {
    const surroundings = createSurroundings();
    const cast = createEncounters();
    Object.assign(cast.link, { mount: () => login });
    const recordings: Recording[] = [];
    const painting = createPainting({ ...surroundings.device, submit: (recording) => { recordings.push(recording); } }, life.current, false, cast, () => {});
    painting.resize(SIZE, { resting: 1, moving: 1 });
    let now = 0;
    const paint = async (pointed: string | null = null) => {
      now += 1000 / 60;
      painting.draw(VIEW, { ...AT_REST, now, clock: 100 + now / 1000, stage: SIZE, pointed, pointer: null, pressed: {}, awake: {}, changed: changedBy([]) });
      await new Promise((done) => { setImmediate(done); });
      return recordings.at(-1)!;
    };
    return { paint, asked: surroundings.asked };
  }

  it('resumes the trail after a graphics restart only on the same open map', () => {
    const surroundings = createSurroundings();
    const cast = createEncounters();
    // Here level 4 runs out at just over one CSS pixel per 亿里 on a 2x screen.
    const view = { east: -1629, north: 2625, scale: 1.08 };
    const stage = { width: 390, height: 844 };
    let clock = 0;
    function mount(encounters: typeof cast, still = false) {
      const painting = createPainting(surroundings.device, life.current, still, encounters, () => {});
      painting.resize({ width: 780, height: 1688, ratio: 2 }, { resting: 1, moving: 1 });
      return (seconds: number, moving = false) => {
        clock += seconds;
        painting.draw(view, {
          ...AT_REST, stage, seconds, moving, clock, now: clock * 1000, pointed: null, pointer: null, pressed: {}, awake: {}, changed: changedBy([]),
        });
        return surroundings.painted?.passes.flatMap(({ moves }) => moves).filter(({ pipeline }) => pipeline === 'footprints').length;
      };
    }
    const tracks = mount(cast);
    expect([tracks(3, true), tracks(1), tracks(1)]).toEqual([0, 0, 1]);
    expect(mount(cast)(.1, true)).toBe(1);
    expect(mount(createEncounters())(.1, true)).toBe(0);
    expect(mount(cast, true)(3)).toBe(0);
  });

  it('paints only what hides the map, and all of the map in the first frame after that', async () => {
    let hides = false;
    const { paint } = begin({ hides: () => hides });
    const whole = ['ground', 'maps', 'fronts', 'mist', 'canvas', 'signs'];
    for (let frame = 0; frame < 120; frame += 1) await paint();
    const before = await paint();
    expect(before.passes.map(({ on }) => on)).toEqual(whole);
    expect(before.passes[0].resting).toBe(true);
    hides = true;
    const hidden = [await paint(), await paint()];
    expect(hidden.map(({ passes }) => passes.map(({ on, moves }) => [on, moves.filter(({ pipeline }) => pipeline === 'name' || pipeline === 'mark').length]))).toEqual([[['signs', 0]], [['signs', 0]]]);
    hides = false;
    const { steady, passes } = await paint();
    expect(passes.map(({ on }) => on)).toEqual(whole);
    expect([steady, ...passes.slice(0, 3).map(({ resting }) => resting)]).toEqual([false, false, false, false]);
  });

  it('goes on loading the map while that is hidden', async () => {
    const { paint, asked } = begin({ hides: () => true });
    for (let frame = 0; frame < 60; frame += 1) await paint();
    expect(asked.length).toBeGreaterThan(3);
  });

  it('paints a square of the resting ground anew for a shader that is warmed up on it, or that would not be drawn with', async () => {
    const { paint } = begin();
    const drawn: number[] = [];
    for (let frame = 0; frame < 240; frame += 1) {
      const { areas, passes: [{ on, moves, resting }] } = await paint('sunset');
      if (on === 'ground' && resting && moves.some(({ pipeline }) => pipeline === 'glacier')) drawn.push(areas);
    }
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toBeGreaterThan(0);
  });
});
