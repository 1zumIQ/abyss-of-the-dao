/** The weak water, its long descent and a sheet of the immortal with sixty-four drawings of his hand. */
import path from 'node:path';
import { smooth, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp, { type OverlayOptions } from 'sharp';
import { MADE } from '../kit/browser';
import { gesture } from './hand';

const { sage, hand, sheet: { wide, high, cell: [width, height] }, abyss } = WONDERS.feather;
const original = (name: string) => path.resolve(import.meta.dirname, '../originals/feather', name + '.webp');
const made = (name: string) => path.join(MADE, 'feather', 'feather-' + name + '.png');

await sharp(original('bend')).png().toFile(made('bend'));
await sharp(original('abyss')).resize(...abyss).png().toFile(made('abyss'));

// Keep the wrist, with an overlap in the shadow at the base of the thumb.
const portrait = await sharp(original('sage')).raw().toBuffer();
for (let y = hand.top; y < hand.top + hand.height; y++) {
  for (let x = 0; x < hand.left + hand.width; x++) {
    const i = (y * sage.width + x) * 4 + 3;
    portrait[i] = Math.round(portrait[i] * smooth((x - 163) / 38));
  }
}
const poses: OverlayOptions[] = [];
for (let i = 0; i < hand.rows * hand.columns; i++) {
  const drawing = await gesture(i / (hand.rows * hand.columns - 1));
  for (let j = 0; j < drawing.length; j += 4) {
    const x = hand.left + ((j / 4) % width) / hand.density;
    drawing[j + 3] = Math.round(drawing[j + 3] * (1 - smooth((x - 201) / 23)));
  }
  poses.push({
    input: drawing, raw: { width, height, channels: 4 },
    left: i % hand.columns * width, top: high + Math.floor(i / hand.columns) * height,
  });
}
await sharp(portrait, { raw: { width: sage.width, height: sage.height, channels: 4 } }).resize(wide)
  .extend({ bottom: height * hand.rows, background: '#00000000' }).composite(poses).png().toFile(made('sage'));
