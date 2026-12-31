/** Keep the current and mist of the two wider windows off the ledge. Let only the foliage sway on it. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { MOTION, smooth, WINDOW_EDGE } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';
import { ferns, leaves, ledge, span } from './traced';

async function mask(outline: string, size: number, blur = 0) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${span} ${span}" width="${size}" height="${size}"><path d="${outline}" fill="#fff"/></svg>`;
  const alpha = sharp(Buffer.from(svg)).extractChannel('alpha');
  return (blur ? alpha.blur(blur) : alpha).raw().toBuffer();
}

async function windowOf(name: string, kind: string) {
  const [east, north, half] = MOTION[name];
  const file = path.resolve(import.meta.dirname, '../../originals/map/maps/windows', name, kind + '.webp');
  const { data, info: { width } } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const west = east - half, top = north + half, across = 2 * half;
  function at(e: number, n: number, channel: number) {
    const x = (e - west) / across * width - .5, y = (top - n) / across * width - .5;
    const left = Math.floor(x), up = Math.floor(y), u = x - left, v = y - up;
    const p = (left + up * width) * 3 + channel, q = p + width * 3;
    return (1 - v) * ((1 - u) * data[p] + u * data[p + 3]) + v * ((1 - u) * data[q] + u * data[q + 3]);
  }
  return { at, west, across, width };
}

export async function wind(folder: string) {
  mkdirSync(folder, { recursive: true });
  const [east, north, half] = MOTION.market;
  for (const kind of ['mist', 'flow', 'sway']) {
    const left = await windowOf('wide-e01', kind), right = await windowOf('wide-e11', kind);
    const size = left.width, channels = kind === 'flow' ? 3 : 1;
    const wood = await mask(ledge, size), near = await mask(ledge, size, 10);
    const wide = await mask(ledge, size, 36);
    const trees = await mask(leaves, size, 7), fronds = await mask(ferns, size, 3);
    const drawing = Buffer.alloc(size * size * channels);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const p = j * size + i, x = (i + .5) / size * span, y = (j + .5) / size * span;
      const e = east - half + x / span * (2 * half), n = north + half - y / span * (2 * half);
      const share = smooth((e - right.west) / (right.across * WINDOW_EDGE));
      const base = (c = 0) => Math.round(left.at(e, n, c) * (1 - share) + right.at(e, n, c) * share);
      if (kind === 'mist') {
        let code = base();
        if (wood[p] > 127) code = 0;
        else if (code > 183) code = Math.min(code, 194 + (code - 194) * (1 - smooth(near[p] / 120)));
        else if (code > 98) code = Math.min(code, 102 + 66 * smooth((106 - wide[p]) / 97));
        drawing[p] = Math.round(code);
      } else if (kind === 'flow') {
        const keep = 1 - smooth(near[p] / 115);
        for (let c = 0; c < 3; c++) drawing[p * 3 + c] = Math.round(128 + (base(c) - 128) * keep);
      } else {
        const bough = trees[p] * (.38 + .16 * Math.cos(x * .057 + y * .019));
        const fern = fronds[p] * (.26 + .12 * Math.sin(x * .077));
        drawing[p] = wood[p] === 0 ? base() : Math.round(Math.max(bough, fern));
      }
    }
    await sharp(drawing, { raw: { width: size, height: size, channels } })
      .webp({ lossless: true, effort: 6 }).toFile(path.join(folder, kind + '.webp'));
  }
}
