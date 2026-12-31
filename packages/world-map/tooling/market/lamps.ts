/** The four pools of light and the same hollow when the lamps go out. */
import path from 'node:path';
import { clamp, LAMPS, LIGHT_SPAN, mix, MOTION, smooth } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';
import { MADE } from '../kit/browser';

export const folder = path.join(MADE, 'market');
export const original = (name: string) => sharp(path.resolve(import.meta.dirname, '../originals/market', name + '.webp'));
export const rgba = (data: Buffer, width: number, height: number) => sharp(data, { raw: { width, height, channels: 4 } });
export const byte = (x: number) => clamp(Math.round(x), 0, 255);

const { data, info } = await original('hollow').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const [east, north, half] = MOTION.market;
const scale = info.width / (2 * half);
const west = east - half, top = north + info.height / (2 * scale);
export const hollow = { west, top, scale, width: info.width, height: info.height };
export const side = Math.round(LIGHT_SPAN * scale);

// Horizontal and vertical radii of the paper, flame strength and the offset of the fruit underneath, in lamp order.
const paper = [[4.7, 6.7, .69, 0], [4.9, 6.3, .78, 0], [6.2, 7.5, .97, -22], [6.3, 7, .9, 29]];
const lamps = LAMPS.map(([x, y], i) => {
  const [w, h, flame, offset] = paper[i];
  return { x: Math.round((x - west) * scale), y: Math.round((top - y) * scale), w, h, flame, offset };
});

/** Keep the soot and paper. Cool the amber on the wood, even a little way from each flame. */
export function unlit() {
  const dark = Buffer.from(data);
  for (let y = 412; y < 704; y++) for (let x = 466; x < 901; x++) {
    const p = (y * info.width + x) * 4;
    const [r, g, b] = data.subarray(p, p + 3);
    let shade = 0;
    for (const lamp of lamps) {
      const u = x - lamp.x, v = y - lamp.y;
      const heart = smooth(2.12 - Math.hypot(u / lamp.w, v / lamp.h));
      const spill = Math.exp(-((u * u / 53 + v * v / 54) / 47));
      shade = Math.max(shade, Math.min(1, heart * 1.26 + spill * .9) * (.42 + .58 * clamp((r - b + 2) / 28)));
    }
    const inside = smooth((1 - Math.hypot((x - 680) / 201, (y - 562) / 124)) * 3);
    const cool = clamp(shade * .93 + inside * (.12 + .16 * clamp((r - b + 2) / 40)));
    const ash = (r * .299 + g * .587 + b * .114) ** .69 * 1.35;
    dark[p] = byte(mix(r, ash * .63, cool));
    dark[p + 1] = byte(mix(g, ash + 5, cool));
    dark[p + 2] = byte(mix(b, ash * .88 + 9, cool));
  }
  return rgba(dark, info.width, info.height);
}

/** A drawing of each lamp with the light it casts on the posts, fruit and steps. */
export function lights() {
  const width = lamps.length * side;
  const sheet = Buffer.alloc(width * side * 4);
  for (const [k, { x, y, w, h, flame, offset }] of lamps.entries()) {
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const u = i - side / 2, v = j - side / 2;
      const p = (x + u + (y + v) * info.width) * 4;
      const [r, g, b] = data.subarray(p, p + 3);
      const luma = .299 * r + .587 * g + .114 * b;
      const bound = smooth((88 - Math.hypot(u, v)) / 23);
      const radius = Math.sqrt((u / w) ** 2 + (v / h) ** 2);
      const glow = smooth((r - 100) / 76) * smooth(2 - radius);
      const wick = Math.exp(-(u * u / 6 + v * v / 14));
      const below = Math.exp(-(((u + offset) / 44) ** 2 + ((v - 36) / 26) ** 2));
      const face = Math.exp(-((u * u + v * v) / 1720));
      const hot = Math.exp(-((u * u + v * v) / 197));
      const timber = clamp((luma - 13) / 64), leaf = clamp((g - r) / 30);
      const slab = clamp((r - b + 4) / 14) * clamp((luma - 17) / 33);
      const steps = slab * Math.exp(-(((u + (k === 1 ? 39 : -14)) / 33) ** 2 + ((v - 51) / 41) ** 2));
      const soft = (.122 + .25 * timber) * face + .29 * below * slab + .18 * steps;
      let alpha = clamp((.4 * hot + soft) * flame + glow * 1.1 + wick) * bound;
      const t = smooth(glow * 1.1), shade = clamp(.64 + .59 * timber - .16 * leaf + .2 * hot);
      const rim = smooth((radius - .54) * 2);
      const rib = (.5 + .5 * Math.cos((u + .04 * v) * 1.85)) ** 1.6 * t * rim;
      let red = mix(144 + .78 * r + hot * 59, 255, t) * shade;
      let green = mix(47 + g * .62 + hot * 15, 122 + .5 * g + wick * 46 - 42 * rim - 32 * rib, t) * shade;
      let blue = mix(5 + b * .62 + hot * 6, 42 + .5 * b + wick * 68 - 28 * rim - 23 * rib, t) * shade;
      if (Math.abs(v) === Math.round(h) && Math.abs(u + .1 * v) < w * .78) {
        alpha = .97; red = 100 + (u + w) * 4; green = 57; blue = 23;
      }
      const tassel = v > h + 1 && v < h + 11 && Math.abs(u - .38 * Math.sin(v * 1.6) - .07 * v) < 1.1;
      if (tassel || (v === Math.round(h) + 2 && Math.abs(u) < 2)) {
        alpha = .79; red = 161 + 42 * Math.sin(v); green = 67 + 42 * Math.sin(v); blue = 21;
      }
      sheet.set([byte(red), byte(green), byte(blue), byte(alpha * 255)], (k * side + i + j * width) * 4);
    }
  }
  return rgba(sheet, width, side);
}
