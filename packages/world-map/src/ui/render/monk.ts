import { around, overlap } from '../art/ground';
import { CRESTS, MONK, MONK_SHEET } from '../art/monk';
import type { Picture } from '../art/index';
import { MONK_PICTURES } from '../art/pictures';
import { monkAt, sweptAt } from '../life/monk';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { width, height, scale, foot, columns, down } = MONK_SHEET;
const GRID = [columns, (down + 1) / columns];
const PAVING = around([...MONK.feet, 16]);
const [FIGURE, STONE] = [1.6, 6];

/** The same drawings show him at work and looking up. */
export function createMonk({ mesh, quad, rectangle, show, surroundings }: Palette): Drawing {
  const visible = latest((look: Look) => {
    const { ground, scale: pixels, view } = look;
    const monk = view.scale > FIGURE && overlap(ground, PAVING) ? fitted(MONK_PICTURES.monk, pixels, 2) : undefined;
    const gate = pixels > STONE && overlap(ground, MONK.gate) ? fitted(MONK_PICTURES.gate, pixels) : undefined;
    return { monk, gate, pictures: [monk, gate].filter((picture) => picture !== undefined) };
  });
  let [near, stirred] = [false, -Infinity];
  /** What showed when he was woken. It is kept while the camera draws back from him. */
  let kept: readonly Picture[] = [];
  let leaves: Mesh | undefined;
  let ridges: Mesh | undefined;
  return {
    draws: ['poses', 'gate', 'leaves', 'drifts'],
    asleep: (look) => visible(look).pictures,
    needs({ look, awake }) {
      if (!awake.monk) kept = visible(look).pictures;
      return awake.monk === undefined ? undefined : { pictures: kept, waits: true };
    },
    ground(draw, { look, now }) {
      const { gate } = visible(look);
      const stone = gate && show(gate, now);
      if (!stone) return;
      const opacity = paintOpacity(now - stone.since) * smooth((look.scale - STONE) / 8);
      draw({ pipeline: 'gate', mesh: rectangle, textures: { picture: stone.texture }, numbers: { area: areaOf(look, MONK.gate), opacity } });
    },
    paint(draw, { look, now, clock, pointed, awake: { monk: since } }) {
      // The leaves finish their flight even when the pointer has already left.
      if (pointed === 'monk' && !near && clock - stirred > 2) stirred = clock;
      near = pointed === 'monk';
      if (since !== undefined) {
        const sweep = sweptAt(since) * smooth((2.6 - look.view.scale) / 1.6);
        if (sweep > 0) {
          ridges ??= mesh({ row: 'corner', data: QUAD }, { row: 'crest', data: Float32Array.from(CRESTS.flat()) });
          draw({ pipeline: 'drifts', mesh: ridges, numbers: { since, sweep }, textures: surroundings });
        }
      }
      const { monk } = visible(look);
      const shown = monk && show(monk, now);
      if (!shown) return;
      const [x, y] = look.on(MONK.feet);
      const size = look.scale / scale;
      const area = [x - size * foot[0], y + size * foot[1], width * size, -height * size];
      const opacity = paintOpacity(now - shown.since) * smooth((look.view.scale - FIGURE) / .85);
      const pose = monkAt(clock, since);
      leaves ??= mesh({ row: 'corner', data: QUAD }, seedsOf(78, 79));
      const numbers = { origin: [x, y], pose, gaze: Math.min(4, clock - stirred), since: since ?? -1, opacity };
      draw({ pipeline: 'leaves', mesh: leaves, numbers: { ...numbers, shade: 1 }, textures: {} });
      draw({ pipeline: 'poses', mesh: quad, numbers: { area, pose, opacity, grid: GRID }, textures: { picture: shown.texture } });
      draw({ pipeline: 'leaves', mesh: leaves, numbers: { ...numbers, shade: 0 }, textures: {} });
    },
  };
}
