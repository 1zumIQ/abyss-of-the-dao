/**
 * Writes down what the program of the water has to know of the leap, out of the map's own code: where the Kun crosses the
 * sea, on which ground each film lies, when it begins and how many pictures it has, and how its sheets are to be read.
 *
 *     pnpm exec tsx packages/world-map/tooling/kun/leap.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BREACH, FRAMES_A_SECOND, SOUND, WATER_EDGE, WATER_GROUND, WATER_REACH, WATERS } from '@daoyuan/world-map/ui/tooling';

const made = path.resolve(import.meta.dirname, '../../../../.daoyuan/world-map/kun');
const leap = {
  framesASecond: FRAMES_A_SECOND, waterReach: WATER_REACH, waterEdge: WATER_EDGE, waterGround: WATER_GROUND,
  films: {
    breach: { crossing: BREACH, ...WATERS.breach },
    dive: { crossing: SOUND, ...WATERS.dive },
  } satisfies Record<keyof typeof WATERS, unknown>,
};

mkdirSync(made, { recursive: true });
writeFileSync(path.join(made, 'leap.json'), `${JSON.stringify(leap, null, 2)}\n`);
