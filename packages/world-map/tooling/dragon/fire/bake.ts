/**
 * Works out the fires of the dragon and keeps their pictures, a minute or less for each.
 *
 *     pnpm exec tsx packages/world-map/tooling/dragon/fire/bake.ts [eye] [ridge] ['{"frames": 20}']
 *
 * Writes to .daoyuan/world-map/dragon: `<fire>.f16` with four numbers of 16 bits for every pixel (how much it glows, how
 * hot that is, and how fast it moves to the right and up, in cells a second), layer after layer and frame after frame, and
 * `<fire>.json` with its shape. `flames.py` lays them on the sheets that the map plays. What stands in braces is laid over
 * the settings of the fires, to try something out.
 */
import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { FIRES } from '@daoyuan/world-map/ui/tooling';
import { MADE, onPage } from '../../browser';
import eye from './eye';
import { FINE, PACE, type Fire } from './fire';
import ridge from './ridge';

const fires: Readonly<Record<string, Fire>> = { eye, ridge };
/** How the map divides the sheet of each. */
const films: Readonly<Record<string, unknown>> = { eye: FIRES.eyes, ridge: FIRES.bones };
const [names, changes] = [false, true].map((braces) => process.argv.slice(2).filter((word) => word.startsWith('{') === braces));
const wanted = names.length > 0 ? names : Object.keys(fires);
const folder = path.join(MADE, 'dragon');
mkdirSync(folder, { recursive: true });

for (const name of wanted) {
  if (!(name in fires)) throw new Error(`There is no fire ${name}, only ${Object.keys(fires).join(' and ')}`);
  const fire = changes.reduce<Fire>((settings, change) => ({ ...settings, ...JSON.parse(change) as Partial<Fire> }), fires[name]);
  const [file, begun] = [openSync(path.join(folder, `${name}.f16`), 'w'), Date.now()];
  await onPage('tooling/dragon/fire/index.html', async (page) => {
    await page.exposeFunction('take', (picture: string) => { writeSync(file, Buffer.from(picture, 'base64')); });
    await page.evaluate(async ([solver, asked]) => { await (await import(solver) as typeof import('./solver')).bake(asked); }, ['/tooling/dragon/fire/solver.ts', fire] as const);
  });
  closeSync(file);
  const { view, picture, layers, frames } = fire;
  writeFileSync(path.join(folder, `${name}.json`), JSON.stringify({ view, picture, layers: layers.length, frames, fine: FINE, pace: PACE, film: films[name] }));
  console.log(`${name}: ${frames} frames in ${Math.round((Date.now() - begun) / 1000)} seconds`);
}
