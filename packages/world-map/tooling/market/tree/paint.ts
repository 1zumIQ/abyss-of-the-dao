/** Join the canopy and the dark hollow at three scales. These four sheets lie wholly on new levels of the tree. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { clamp, mix, ORIGIN, smooth, TILE_PIXELS, TILE_UNITS } from '@daoyuan/world-map/ui/tooling';
import type { Sharp } from 'sharp';
import { byte, folder, hollow, original, rgba, unlit } from '../lamps';
import { wind } from './wind';

// The accepted master used a 12-bit table to undo the map's light. Keep its rounding before the squares are cut.
const inverse = Array.from({ length: 4096 }, (_, i) => {
  let low = 0, high = 1;
  for (let step = 0; step < 16; step++) {
    const t = (high + low) / 2;
    if (t * .66 + t * t * (3 - 2 * t) * .34 < i / 4095) low = t;
    else high = t;
  }
  return byte((low + high) * .5 * 255);
});
const ungrade = (colour: number, light: number) => inverse[Math.round(clamp((light + (colour - light) / 1.14) / 255) * 4095)];

/** Size before sharpening, with one and the same resampling for both paintings. */
async function windowOf(source: Sharp, across: number, pixels: number) {
  const { data, info } = await source.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = Math.min(info.width, Math.round(across * pixels));
  return rgba(data, info.width, info.height).resize({ width, kernel: 'lanczos3' })
    .sharpen({ sigma: .98, m1: .82, m2: 1.1, x1: 8, y2: 12, y3: 12 }).raw().toBuffer({ resolveWithObject: true });
}

function sample({ data, info: { width, height } }: Awaited<ReturnType<typeof windowOf>>, x: number, y: number) {
  const e = x - .5, n = y - .5, left = Math.floor(e), up = Math.floor(n);
  if (left < 0 || up < 0 || left + 1 >= width || up + 1 >= height) return [0, 0, 0];
  const p = (up * width + left) * 4, q = p + width * 4;
  return [0, 1, 2].map(c => mix(mix(data[p + c], data[p + c + 4], e - left), mix(data[q + c], data[q + c + 4], e - left), n - up));
}

const out = process.argv[2] ?? path.resolve(import.meta.dirname, '../../originals/map');
const painting = path.join(out, 'painting');
mkdirSync(painting, { recursive: true });
mkdirSync(folder, { recursive: true });
const dark = unlit(), canopy = original('canopy');
await dark.clone().png().toFile(path.join(folder, 'unlit.png'));
const [crownWest, crownTop, crownWidth] = [2740, 636, 400];

for (const [level, column, row] of [[5, 21, 14], [6, 42, 29], [6, 43, 29], [7, 86, 59]]) {
  const span = TILE_UNITS / 2 ** level, pixels = TILE_PIXELS / span;
  const left = ORIGIN.west + column * span, north = ORIGIN.north - row * span;
  const paint = Buffer.alloc(TILE_PIXELS * TILE_PIXELS * 4);
  const leaves = await windowOf(canopy.clone(), crownWidth, pixels);
  const roots = await windowOf(dark.clone(), hollow.width / hollow.scale, pixels);
  for (let j = 0; j < TILE_PIXELS; j++) for (let i = 0; i < TILE_PIXELS; i++) {
    const x = left + (i + .5) / pixels, y = north - (j + .5) / pixels;
    if (level === 5 && (x < 2780 || x > 3126 || y > 621 || Math.hypot((x - 2963) / 192, (y - 432) / 209) > 1)) continue;
    if (level === 6 && (x < 2891 || x > 3079 || y > 393)) continue;
    const u = (x - hollow.west) * hollow.scale, v = (hollow.top - y) * hollow.scale;
    const share = smooth(Math.min((u - 35) / 211, (v - 78) / 145, (1508 - u) / 204, (984 - v) / 144));
    const leaf = sample(leaves, (x - crownWest) * leaves.info.width / crownWidth, (crownTop - y) * leaves.info.height / crownWidth);
    const wood = sample(roots, u * roots.info.width / hollow.width, v * roots.info.height / hollow.height);
    const [r, g, b] = leaf.map((value, k) => mix(value, wood[k], share));
    const light = r * .299 + g * .587 + b * .114;
    paint.set([ungrade(r * .955, light), ungrade(g * .98, light), ungrade(b * 1.013, light), 255], 4 * (j * TILE_PIXELS + i));
  }
  await rgba(paint, TILE_PIXELS, TILE_PIXELS).webp({ lossless: true, effort: 6 })
    .toFile(path.join(painting, [level, column, row].join('-') + '.webp'));
}
await wind(path.join(out, 'maps/windows/market'));
