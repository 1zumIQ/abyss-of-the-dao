/**
 * Writes down what the simulation has to know of the leap, out of the map's own code: `leap.json` with both films, and
 * `poses.f32` with one row for each moment, which holds the time, where the fish is (east, north), its length and turns,
 * and for every joint of its spine the place, pitch and bearing.
 *
 *     pnpm exec tsx packages/world-map/tooling/kun/poses.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BREACH, FRAMES_A_SECOND, leapAt, SOUND, SPINE, SUBMERGED, WATER_REACH, WATERS } from '@daoyuan/world-map/ui/tooling';

const made = path.resolve(import.meta.dirname, '../../../../.daoyuan/world-map/kun');

/** Poses a second. The simulation takes 120 steps in it and looks between them. */
const RATE = 480;
const poses = Array.from({ length: Math.floor(SUBMERGED * RATE) + 1 }, (_, index) => {
  const time = index / RATE;
  const { at, length, spine, turns } = leapAt(time);
  return [time, ...at, length, ...turns, ...spine];
});
const leap = {
  rate: RATE, joints: SPINE, framesASecond: FRAMES_A_SECOND, waterReach: WATER_REACH,
  films: {
    breach: { crossing: BREACH, ...WATERS.breach },
    dive: { crossing: SOUND, ...WATERS.dive },
  } satisfies Record<keyof typeof WATERS, unknown>,
};

mkdirSync(made, { recursive: true });
writeFileSync(path.join(made, 'poses.f32'), new Float32Array(poses.flat()));
writeFileSync(path.join(made, 'leap.json'), `${JSON.stringify(leap, null, 2)}\n`);
console.log(`${poses.length} poses of ${SPINE} joints`);
