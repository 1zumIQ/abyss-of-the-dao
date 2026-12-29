import { describe, expect, it } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { HEAP } from '../art/duel';
import { changedBy } from '../art/lands';
import { DUEL_PICTURES } from '../art/pictures';
import { DUEL_COURSE, DUEL_TIME, MOST_LIGHTS, STEEL, steelAt } from '../life/duel';
import type { Mesh } from './device';
import { createDuel } from './duel';
import { lookAt, scaleOver, type Frame } from './look';
import type { Draw } from './recorder';

const texture = { release() {} };
const mesh: Mesh = { kind: 'mesh' };
const FRAMES = Array.from({ length: Math.ceil(DUEL_TIME.ends * 60) }, (_, frame) => frame / 60);
const duel = createDuel({
  mesh: () => mesh, quad: mesh, rectangle: mesh, blank: texture, show: () => ({ texture, since: 0, clock: 0 }),
  surroundings: { grainMap: texture, scene: texture, motion: texture, air: texture, things: texture, front: texture, haze: texture, heaves: texture },
  films: { show: () => undefined },
});
/** What the camera shows on a stage so long after the press, from as near as it goes along. */
function frameAt(since: number, stage: Readonly<{ width: number; height: number }>, ratio: number): Frame {
  const on = { width: stage.width * ratio, height: stage.height * ratio, ratio };
  const { bounds } = DUEL_COURSE.shot.view(since, stage.width / stage.height);
  const [west, south, east, north] = bounds;
  const view = { east: (west + east) / 2, north: (south + north) / 2, scale: scaleOver(lookAt({ east: HEAP[0], north: HEAP[1], scale: 1 }, on), bounds) / ratio };
  return { stage, look: lookAt(view, on), now: since * 1000, clock: since, pointed: null, pointer: null, changed: changedBy([]), ...AT_REST, awake: { duel: since }, pressed: {} };
}

describe('the painter of the duel', () => {
  it.each([[1440, 900, 2], [1920, 1080, 1], [2560, 1440, 1], [1180, 820, 2], [390, 844, 3], [390, 844, 2]])('loads every sheet once and as fine as it shows, on a stage of %i by %i with %i pixels to a pixel', (width, height, ratio) => {
    const frames = FRAMES.map((since) => frameAt(since, { width, height }, ratio));
    const asked = new Set(frames.map((frame) => JSON.stringify(duel.needs?.(frame, false)?.pictures.map((picture) => [picture.key, picture.width]))));
    expect(asked.size).toBe(1);
    const { key, width: whole, units } = DUEL_PICTURES.arms;
    const loaded = duel.needs?.(frames[0], false)?.pictures.find((picture) => picture.key === key)?.width ?? 0;
    const shown = Math.max(...frames.map(({ look, clock }) => units * look.scale * Math.max(...STEEL.map((id) => steelAt(id, clock).near))));
    expect(loaded).toBeGreaterThanOrEqual(Math.min(whole, shown));
  });

  it('has a row for every light that shines at once, and none too many', () => {
    const shining = FRAMES.map((since) => {
      let rows = 0;
      const draw: Draw = (call) => { if (call.pipeline === 'sundown') rows = Array.from({ length: MOST_LIGHTS }, (_, row) => (call.numbers as unknown as { lights: Float32Array }).lights[row * 4 + 3]).filter((strong) => strong > 0).length; };
      duel.paint?.(draw, frameAt(since, { width: 1440, height: 900 }, 2), [], 0);
      return rows;
    });
    expect(Math.max(...shining)).toBe(MOST_LIGHTS);
  });
});
