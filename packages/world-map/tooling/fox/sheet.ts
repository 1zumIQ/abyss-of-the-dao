/** Lay the drawings on the same stone and lift the nearer branches out of the painting. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { clamp, smooth, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp, { type OverlayOptions } from 'sharp';
import { MADE } from '../kit/browser';
import { drawings, folded } from './traced';

const folder = path.join(MADE, 'fox');
const original = (name: string) => sharp(path.resolve(import.meta.dirname, '../originals/fox', name + '.webp'));
const { sheet: { columns, rows, cell, sole, boughs, mask } } = WONDERS.fox;
const byte = (value: number) => clamp(Math.round(value), 0, 255);
const rgba = (data: Buffer, width: number, height: number) => sharp(data, { raw: { width, height, channels: 4 } });

/** The two sprays that cross the path, from the close painting. Trace the mass of each, then pick out the petals above it by colour. */
async function sprays() {
  const [left, top, width, height] = boughs;
  const paint = await original('terrace').extract({ left, top, width, height }).removeAlpha().raw().toBuffer();
  const cover = Buffer.alloc(width * height * 4);
  for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) {
    const [x, y, i] = [left + u, top + v, v * width + u];
    const [red, green, blue] = paint.subarray(i * 3);
    const pink = smooth((red - green - 27) / 19) * smooth((blue - green - 2) / 12);
    const rim = Math.min(681 + Math.abs(x - 818) * .25, 525 + Math.abs(x - 1078) * 1.05, 605 + Math.abs(x - 1218) * .39);
    const path = Math.max(smooth((x - 920) / 38), smooth((y - 592) / 15));
    cover[i * 4 + 3] = byte(255 * Math.max(smooth((y - rim) / 22), path * pink * smooth((y - rim + 150) / 50)));
  }
  return rgba(cover, width, height).resize(mask[2] * cell, mask[3] * cell, { fit: 'fill' }).png().toBuffer();
}

/** Cool the shadows under the fur and strengthen the few dark marks that survive the reduction to map scale. */
async function figures() {
  const layers: OverlayOptions[] = [];
  for (const { name, scale, poses } of drawings) {
    const painting = original(name);
    if (folded[name]) {
      const { width, height } = await painting.metadata();
      const cut = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${folded[name]}</svg>`);
      painting.composite([{ input: cut, blend: 'dest-out' }]);
    }
    const { data, info } = await painting.raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      data[i] = byte(data[i] * 1.055 - 11);
      data[i + 1] = byte(data[i + 1] * 1.075 - 13);
      data[i + 2] = byte(data[i + 2] * 1.025 + 5);
      data[i + 3] = byte(smooth((data[i + 3] - 22) / 211) * 255);
    }
    for (const [x, y, right, bottom, centre, foot] of poses) {
      const width = right - x;
      const pose = await rgba(data, info.width, info.height)
        .extract({ left: x, top: y, width, height: bottom - y }).resize(Math.round(width * scale)).png().toBuffer();
      const left = (layers.length % columns) * cell + sole[0] - Math.round((centre - x) * scale);
      const top = Math.floor(layers.length / columns) * cell + sole[1] - Math.round((foot - y) * scale);
      layers.push({ input: pose, left, top });
    }
  }
  return layers;
}

mkdirSync(folder, { recursive: true });
const layers = await figures();
layers.push({ input: await sprays(), left: mask[0] * cell, top: mask[1] * cell });
const sheet = path.join(folder, 'sheet.png');
await sharp({ create: { width: columns * cell, height: rows * cell, channels: 4, background: '#00000000' } })
  .composite(layers).png().toFile(sheet);
const pair = (row: number) => sharp(sheet).extract({ left: 0, top: row * cell, width: 2 * cell, height: cell }).png().toBuffer();
await sharp({ create: { width: 2 * cell, height: 2 * cell, channels: 4, background: '#00000000' } })
  .composite([{ input: await pair(0), top: 0, left: 0 }, { input: await pair(7), top: cell, left: 0 }])
  .png().toFile(path.join(folder, 'cub.png'));
