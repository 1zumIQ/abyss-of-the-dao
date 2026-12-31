/**
 * Draws the sea of the Kun, after `coast.py`.
 *
 *     pnpm exec tsx kun/water/bake.ts breach|dive [FROM TO ...]
 *     pnpm exec tsx kun/water/bake.ts look breach|dive SECONDS ... [bare]
 *
 * The first draws a film, or its pictures from one to before another, as many such stretches as are told, and writes down their sheets for `films.py`: to
 * .daoyuan/world-map/kun/<film>/sheets/<picture>, red, green and blue of each pixel as bytes. The second draws moments,
 * so many seconds after the press, to look at them on the plain sea: <film>/looks/<seconds>.png beside that. With `bare` they
 * show nothing but the form of the sea, lit like clay.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  BREACH, FILMS, FRAMES_A_SECOND, SHEETS, SOUND, WATER_EDGE, WATER_GROUND, WATER_REACH, WATERS,
} from '@daoyuan/world-map/ui/tooling';
import { MADE, onGpu } from '../../kit/browser';
import type { Film } from './film';

const looks = process.argv[2] === 'look';
const [name, ...words] = process.argv.slice(looks ? 3 : 2);
const [bare, numbers] = [looks && words.includes('bare'), words.filter((word) => word !== 'bare').map(Number)];
if (name !== 'breach' && name !== 'dive') throw new Error(`There is no film ${name}, only breach and dive`);

const { area: [west, south, east, north], frames, size, sheet } = FILMS[`kun-${name}`];
const crossing = { breach: BREACH, dive: SOUND }[name];
const made = path.join(MADE, 'kun', name);
const film: Film = {
  name, begins: WATERS[`kun-${name}`], pace: FRAMES_A_SECOND, size, parts: SHEETS[sheet],
  ground: [(west + east) / 2 - crossing[0], (south + north) / 2 - crossing[1], east - west, north - south],
  edge: WATER_EDGE, reach: WATER_REACH, plain: WATER_GROUND, coast: `/@fs${made}/coast.f32`, bare,
};
const folder = path.join(made, looks ? 'looks' : 'sheets');
mkdirSync(folder, { recursive: true });

type Studio = typeof import('./studio');
if (looks) {
  await onGpu<Studio, 'look'>('kun/water/studio.ts', 'look', [film, numbers], (picture, seconds) => {
    const file = path.join(folder, `${Number(seconds).toFixed(2)}.png`);
    writeFileSync(file, picture);
    console.log(file);
  });
} else {
  const begun = Date.now();
  const told = numbers.length > 0 ? numbers : [0, frames];
  const stretches = told.flatMap((from, index) => (index % 2 === 0 ? [[from, told[index + 1]] as const] : []));
  let drawn = 0;
  await onGpu<Studio, 'bake'>('kun/water/studio.ts', 'bake', [film, stretches], (bytes, picture) => {
    writeFileSync(path.join(folder, `${String(picture).padStart(4, '0')}.rgb`), bytes);
    drawn += 1;
  });
  console.log(`${name}: ${drawn} pictures in ${Math.round((Date.now() - begun) / 1000)} seconds`);
}
