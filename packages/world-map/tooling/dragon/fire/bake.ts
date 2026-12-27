/**
 * Works out the fires of the dragon and keeps their pictures, a minute or less for each.
 *
 *     pnpm exec tsx dragon/fire/bake.ts [eye] [ridge] ['{"frames": 20}']
 *
 * Writes to .daoyuan/world-map/dragon: `<fire>.f16` with four numbers of 16 bits for every pixel (how much it glows, how
 * hot that is, and how fast it moves to the right and up, in cells a second), layer after layer and frame after frame, and
 * `<fire>.json` with its shape. `flames.py` lays them on the sheets that the map plays. What stands in braces is laid over
 * the settings of the fires, to try something out.
 */
import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { MADE, onGpu } from '../../kit/browser';
import eye from './eye';
import { FINE, PACE, type Fire } from './fire';
import ridge from './ridge';

const fires: Readonly<Record<string, Fire>> = { eye, ridge };
const [names, changes] = [false, true].map((braces) => process.argv.slice(2).filter((word) => word.startsWith('{') === braces));
const wanted = names.length > 0 ? names : Object.keys(fires);
const folder = path.join(MADE, 'dragon');
mkdirSync(folder, { recursive: true });

for (const name of wanted) {
  if (!(name in fires)) throw new Error(`There is no fire ${name}, only ${Object.keys(fires).join(' and ')}`);
  const fire = changes.reduce<Fire>((settings, change) => ({ ...settings, ...JSON.parse(change) as Partial<Fire> }), fires[name]);
  const [file, begun] = [openSync(path.join(folder, `${name}.f16`), 'w'), Date.now()];
  await onGpu<typeof import('./solver')>('dragon/fire/solver.ts', 'bake', [fire], (picture) => { writeSync(file, picture); });
  closeSync(file);
  const { view, picture, socket, layers, frames } = fire;
  writeFileSync(path.join(folder, `${name}.json`), JSON.stringify({ view, picture, socket, layers: layers.length, frames, fine: FINE, pace: PACE }));
  console.log(`${name}: ${frames} frames in ${Math.round((Date.now() - begun) / 1000)} seconds`);
}
