/**
 * Lays the poses of the beast out on sheets, for the painter to paint over them.
 *
 *     pnpm exec tsx gourd/layout.ts [SHEET ...]
 *
 * The sheets go to `.daoyuan/world-map/gourd/<sheet>-layout.webp`, where `kit/paint.py` finds them as `made/<sheet>-layout`. Every
 * drawing stands on the same spot of its cell. `sheets.json` beside them tells `cels.py` the same.
 * `rough.webp` shows six poses as flat shapes, for whoever designs the beast.
 *
 *     pnpm exec tsx gourd/layout.ts worn
 *
 * tells for the drawings in which the beast wears hat and gourd where its crown and the middle of its mane are and how far it leans.
 * `HOLDS` and `MANES` in `life/gourd-things.ts` are made from that.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { KEPT, liesOf, SHEET, SHEETS } from './sheets';
import { POSES, SLEEVES } from './poses';
import { drawn, sleeved, worn } from './rig';

const folder = '../../../.daoyuan/world-map/gourd';
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/sheets.json`, JSON.stringify({ size: SHEET, lies: Object.fromEntries(Object.keys(SHEETS).map((name) => [name, liesOf(name)])), sheets: SHEETS, kept: KEPT }));
/** Every drawing by its run. */
const drawings: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(Object.entries(POSES).map(([run, poses]) => [run, poses.map((pose) => drawn(pose, 'rough'))])), ...Object.fromEntries(Object.entries(SLEEVES).map(([run, poses]) => [run, poses.map(sleeved)])),
};
const wanted = process.argv.slice(2);
if (wanted[0] === 'worn') {
  for (const run of ['sling', 'don', 'stroll', 'held'] as const) {
    for (const one of KEPT[run] ?? POSES[run].keys()) {
      const [from, which] = typeof one === 'number' ? [run, one] : one;
      const { crown, mane, lean } = worn(POSES[from as keyof typeof POSES][which]);
      console.log(run.padEnd(7), from.padEnd(7), which, 'crown', ...crown.map(Math.round), 'mane', ...mane.map(Math.round), 'leans', Math.round(lean));
    }
  }
  process.exit();
}
/** So many drawings side by side on one ground, each moved and scaled to its cell. */
const picture = ([wide, high]: readonly [number, number], ground: string, columns: number, cells: readonly string[], [x, y]: readonly [number, number], scale: number) => {
  const [across, down] = [wide / columns, high / Math.ceil(cells.length / columns)];
  const placed = cells.map((cell, i) => `<g transform="translate(${(i % columns) * across + x} ${Math.floor(i / columns) * down + y}) scale(${scale})">${cell}</g>`);
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${high}"><rect width="100%" height="100%" fill="${ground}"/>${placed.join('')}</svg>`), { limitInputPixels: false }).webp({ lossless: true });
};
if (wanted.length === 0) await picture([1536, 1024], '#d9d6d0', 3, [POSES.idle[0], POSES.freeze[3], POSES.regard[7], POSES.joy[2], POSES.dizzy[1], POSES.stroll[2]].map((pose) => drawn(pose)), [262, 440], 1.55).toFile(`${folder}/rough.webp`);
// Four of them large, for the model that says how the beast is painted.
if (wanted.length === 0 || wanted.includes('model')) await picture(SHEET, '#00ff00', 2, [POSES.idle[0], POSES.idea[3], POSES.caught[2], POSES.joy[2]].map((pose) => drawn(pose, 'rough')), [600, 700], 2.9).toFile(`${folder}/model-layout.webp`);
for (const [name, runs] of Object.entries(SHEETS)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  const { grid: [columns, rows], place, unit } = liesOf(name);
  const cells = runs.flatMap(([run, from, to]) => drawings[run].slice(from, to + 1));
  if (cells.length !== columns * rows) throw new Error(`${name} has ${cells.length} drawings for ${columns * rows} cells`);
  await picture(SHEET, '#00ff00', columns, cells, place, unit / 100).toFile(`${folder}/${name}-layout.webp`);
  console.log(name);
}
