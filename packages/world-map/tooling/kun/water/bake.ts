/**
 * Draws the sea of the Kun, after `coast.py`.
 *
 *     pnpm exec tsx kun/water/bake.ts breach|dive [FROM TO]
 *     pnpm exec tsx kun/water/bake.ts look breach|dive SECONDS ...
 *
 * The first draws a film, or its pictures from one to before another, and writes down their sheets for `films.py`: to
 * .daoyuan/world-map/kun/<film>/sheets/<picture>, red, green and blue of each pixel as bytes. The second draws moments,
 * so many seconds after the press, to look at them on the plain sea: <film>/looks/<seconds>.png beside that.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  BREACH, FILMS, FRAMES_A_SECOND, SHEETS, SOUND, WATER_EDGE, WATER_GROUND, WATER_REACH, WATERS,
} from '@daoyuan/world-map/ui/tooling';
import { MADE, onGpu } from '../../kit/browser';
import type { Film } from './film';

const looks = process.argv[2] === 'look';
const [name, ...numbers] = process.argv.slice(looks ? 3 : 2);
if (name !== 'breach' && name !== 'dive') throw new Error(`There is no film ${name}, only breach and dive`);

const { area: [west, south, east, north], frames, size, sheet } = FILMS[`kun-${name}`];
const crossing = { breach: BREACH, dive: SOUND }[name];
const made = path.join(MADE, 'kun', name);
const film: Film = {
  name, begins: WATERS[`kun-${name}`], pace: FRAMES_A_SECOND, size, parts: SHEETS[sheet],
  ground: [(west + east) / 2 - crossing[0], (south + north) / 2 - crossing[1], east - west, north - south],
  edge: WATER_EDGE, reach: WATER_REACH, plain: WATER_GROUND, coast: `/@fs${made}/coast.f32`,
};
const folder = path.join(made, looks ? 'looks' : 'sheets');
mkdirSync(folder, { recursive: true });

type Studio = typeof import('./studio');
if (looks) {
  await onGpu<Studio, 'look'>('kun/water/studio.ts', 'look', [film, numbers.map(Number)], (picture, seconds) => {
    const file = path.join(folder, `${Number(seconds).toFixed(2)}.png`);
    writeFileSync(file, picture);
    console.log(file);
  });
} else {
  const [begun, [from = 0, to = frames]] = [Date.now(), numbers.map(Number)];
  await onGpu<Studio, 'bake'>('kun/water/studio.ts', 'bake', [film, from, to], (bytes, picture) => {
    writeFileSync(path.join(folder, String(picture).padStart(4, '0')), bytes);
  });
  console.log(`${name}: ${to - from} pictures in ${Math.round((Date.now() - begun) / 1000)} seconds`);
}
