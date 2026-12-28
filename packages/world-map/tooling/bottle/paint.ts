/** A painted inset on the last bend of the path, its nearer bough and the light behind the paper panes. */
import path from 'node:path';
import { clamp, mix, smooth, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';
import { MADE } from '../kit/browser';

const { wide, high, resting, shore, detail, cell, flowers, lamp, glass } = WONDERS.bottle;
const original = (name: string) => sharp(path.resolve(import.meta.dirname, '../originals/bottle', name + '.webp'));
const made = (name: string) => path.join(MADE, 'bottle', 'bottle-' + name + '.png');
const svg = (width: number, height: number, ink: string) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${ink}</svg>`,
);

const house = await original('house').removeAlpha().raw().toBuffer();
// The first drawing supplies the fine lines of the tiles, the white flowers and the shutter.
const ledge = svg(wide, high, `<path fill="white" d="M56 287L302 103L539 55L893 165L1169 241L1208 431
  L1440 426L1471 684L1139 729L953 795L749 917L392 769L175 597Z"/>`);
const veil = await sharp(ledge).extractChannel('alpha').blur(42).raw().toBuffer();
const cottage = Buffer.alloc(wide * high * 4);
const layers = Buffer.alloc(cell * cell * 8);
const oil = await sharp(svg(cell, cell, `<g transform="translate(${875 - lamp.x} ${548 - lamp.y})">
  <path fill="#672817" d="M-15 43Q-14 39 -5 37L-2 29L-3 24L-2 21L-4 16Q-15 15 -18 7Q-3 10 17 6Q14 14 3 16L2 21L4 24L2 29L5 37Q14 39 15 43Z"/>
  <path fill="#ffd65c" d="M-17 7L-5 8L14 6L7 9L-11 10Z"/>
  <path fill="#fffcdd" d="M-1 8Q-8 4 -3 -7L0 -17Q1 -10 5 -3Q10 6 -1 8Z"/>
</g>`)).blur(.9).raw().toBuffer();

for (let y = 0; y < high; y++) {
  for (let x = 0; x < wide; x++) {
    const i = y * wide + x;
    const edge = smooth(Math.min(x, wide - x, y, high - y) / 125);
    const colour = house.subarray(3 * i, 3 * i + 3);
    const [red, , blue] = colour;
    cottage.set(colour, 4 * i);
    cottage[4 * i + 3] = Math.round(255 * smooth(veil[i] / 255) * edge);

    const [u, v] = [x - flowers.x, y - flowers.y];
    if (u >= 0 && v >= 0 && u < cell && v < cell) {
      // White petals and olive leaves against the blue mist. The tip of this branch passes in front of the crane.
      const near = smooth((red - blue + 27) / 24) * smooth((x - 1049 + .62 * (y - 552)) / 11);
      const at = (v * 2 * cell + u + cell) * 4;
      layers.set(colour, at);
      layers[at + 3] = Math.round(255 * near * smooth((y - 403) / 14) * smooth((731 - y) / 22) * smooth((cell - u) / 52));
    }
    const [a, b] = [x - lamp.x, y - lamp.y];
    if (a < 0 || b < 0 || a >= cell || b >= cell) continue;
    const row = y + .038 * (x - 830);
    const paper = x >= 830 && x <= 978 && row > 502 && row < 592 ? smooth((blue - red - 7) / 26) : 0;
    const distance = Math.hypot(x - 875, (y - 548) * 1.12);
    const glow = Math.exp(-((distance / 67) ** 2));
    const spill = Math.exp(-((distance / 106) ** 2)) * .45;
    const wick = 4 * (b * cell + a);
    const at = 4 * (b * 2 * cell + a);
    const light = [220 + 64 * glow, 103 + 126 * glow, 35 + 98 * glow];
    for (let k = 0; k < 3; k++) {
      const lit = mix(light[k], oil[wick + k], oil[wick + 3] / 255);
      layers[at + k] = Math.round(clamp(mix([255, 144, 47][k], lit, paper), 0, 255));
    }
    layers[at + 3] = Math.round(255 * mix(spill, 1, paper));
  }
}

// Register the closer tracing on the wider painting. Stop above the surf so the sea goes on moving.
const rocks = svg(wide, high, `<path fill="white" d="M70 367L302 227L450 83L722 196L949 307L1197 413
  L1318 601L1232 803L910 841L796 757L641 614L559 761L247 760L128 610Z"/>`);
const bank = await sharp(rocks).extractChannel('alpha').blur(48).raw().toBuffer();
const full = wide * 1.5;
const scale = full / (shore[2] - shore[0]);
const inset = await sharp(cottage, { raw: { width: wide, height: high, channels: 4 } })
  .resize(Math.round(scale * (detail[2] - detail[0]))).png().toBuffer();
const ground = await original('shore').joinChannel(bank, { raw: { width: wide, height: high, channels: 1 } })
  .png().toBuffer();
const joined = await sharp(ground).resize(full).composite([{
  input: inset, left: Math.round(scale * (detail[0] - shore[0])), top: Math.round(scale * (shore[3] - detail[3])),
}]).png().toBuffer();
await sharp(joined).png().toFile(made('close'));
await sharp(joined).resize(resting).png().toFile(made('house'));
await sharp(layers, { raw: { width: 2 * cell, height: cell, channels: 4 } }).png().toFile(made('answer'));

// Leave the raised cloud pattern and the two bright edges opaque. Thin the green glass over the folded letter.
const { left, width, height, axis } = glass;
const vial = await original('glass').extract({ left, top: 0, width, height }).raw().toBuffer();
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = 4 * (y * width + x);
    const d = Math.abs(x + left - axis);
    const clear = smooth((202 - d) / 83) * smooth((y - 295) / 120) * smooth((825 - y) / 97);
    const shine = smooth((vial[i] - 125) / 65);
    vial[i + 3] = Math.round(255 * clamp(vial[i + 3] / 253) * (1 - .65 * clear * (1 - shine)));
  }
}
await sharp(vial, { raw: { width, height, channels: 4 } }).resize(width / 2).png().toFile(made('glass'));
