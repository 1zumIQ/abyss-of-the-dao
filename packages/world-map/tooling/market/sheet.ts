/** Pack the four lamps and the thirty-eight drawings of the traders. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { clamp, LAMPS, MARKET_POSES, smooth } from '@daoyuan/world-map/ui/tooling';
import sharp, { type OverlayOptions } from 'sharp';
import { folder, lights, original, side } from './lamps';
import { walks } from './traced';

const cell = side * 2, width = LAMPS.length * cell, height = (MARKET_POSES.listen + 2) * cell;
const raw = { width: cell, height: cell, channels: 4 } as const;
const ellipse = (x: number, y: number, w: number, h: number) => Math.exp(-((x / w) ** 2 + (y / h) ** 2));

/** Put the feet on the same line, soften the fur and cast the load's shadow under it. */
function figure(source: Buffer, row: number, across: number, left: number, right: number, [up, end]: number[], [centre, sole]: number[]) {
  const frame = Buffer.alloc(cell * cell * 4);
  for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
    const sx = x + centre + left - cell / 2, sy = y + sole - 330;
    const offset = (sx + sy * across) * 4;
    const inside = sx >= left && sx < right && sy >= up && sy < end;
    const [r, g, b, opacity] = inside ? source.subarray(offset, offset + 4) : [0, 0, 0, 0];
    // The paper shows through the white of the rabbit's coat.
    const patch = row === 1 && ((x - 140) / 42) ** 2 + ((y - 113) / 35) ** 2 < 1 && r > 155;
    const a = patch ? 1 : smooth((opacity / 255 - .36) / .46);
    const edge = 1 - .2 * (1 - a), sun = smooth((250 - y) / 240) * smooth((350 - x) / 220);
    const load = ellipse(x - 185, y - 326, 99, 17), feet = ellipse(x - 175, y - 331, 53, 6);
    const shade = (.49 * load + .43 * feet) * smooth((y - 286) / 30) * smooth((374 - y) / 32);
    const alpha = a + shade * (1 - a), divisor = Math.max(.001, alpha);
    const tone = (c: number, low: number) => Math.round(c * edge * a / divisor + low * (alpha - a) / divisor);
    const ink = smooth((y - 20) / 300), luma = r * .299 + g * .587 + b * .114;
    const vermilion = clamp((r - g - 3) / 62);
    const p = (y * cell + x) * 4;
    frame[p] = tone((r * 1.12 - luma * .12) * (.8 + .25 * sun - .14 * ink) + 10 * vermilion, 4);
    frame[p + 1] = tone(g * (.84 + .16 * sun - .085 * ink) + 3, 16);
    frame[p + 2] = tone(b * (.82 + .075 * sun) + 9, 20);
    frame[p + 3] = Math.round(alpha * 255);
  }
  return frame;
}

mkdirSync(folder, { recursive: true });
const light = path.join(folder, 'light.png');
await lights().png().toFile(light);
const layers: OverlayOptions[] = [{ input: await sharp(light).resize(width, cell).png().toBuffer(), top: 0, left: 0 }];
for (const drawing of walks) {
  // Resize the full drawing. Shrinking during WebP decoding shifts the fur and whiskers on the smaller sheets.
  const source = await original(drawing.name).resize({ width: drawing.width, fastShrinkOnLoad: false }).ensureAlpha().raw().toBuffer();
  for (const [index, soles] of drawing.soles.entries()) {
    const row = drawing.row + index, pitch = drawing.width / soles.length;
    for (const [col, foot] of soles.entries()) {
      const input = figure(source, row, drawing.width, col * pitch, (col + 1) * pitch, drawing.cuts[index], foot);
      layers.push({ input, raw, left: col * cell, top: (row + 1) * cell });
    }
  }
}
await sharp({ create: { width, height, channels: 4, background: '#00000000' } })
  .composite(layers).webp({ lossless: true, effort: 6 }).toFile(path.join(folder, 'market.webp'));
