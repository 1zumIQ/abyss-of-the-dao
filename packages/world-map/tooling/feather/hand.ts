import { chance, clamp, fingerAt, mix, smooth, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';

const { hand } = WONDERS.feather;
const density = 3;
const width = hand.width * density;
const height = hand.height * density;

/** Shade a round, tapering stroke from the same high light that catches the edge of the sleeve. */
export function gesture(time: number) {
  const pixels = Buffer.alloc(width * height * 4);
  function stroke(x: number, y: number, u: number, v: number, r: number, end: number, join = 0) {
    const [dx, dy] = [u - x, v - y];
    const margin = Math.max(r, end) + 1;
    for (let j = Math.floor((Math.min(y, v) - margin - hand.top) * density); j < (Math.max(y, v) + margin - hand.top) * density; j++) {
      for (let i = Math.floor((Math.min(x, u) - margin - hand.left) * density); i < (Math.max(x, u) + margin - hand.left) * density; i++) {
        const [px, py] = [hand.left + i / density, hand.top + j / density];
        const a = clamp(((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy));
        const radius = mix(r, end, a);
        const nx = (px - x - dx * a) / radius;
        const ny = (py - y - dy * a) / radius;
        const d = nx * nx + ny * ny;
        if (d > 1) continue;
        const at = 4 * (j * width + i);
        const light = -nx * .37 - ny * .92;
        const edge = smooth((light - .48) / .51);
        const silver = edge * (.73 + .49 * d);
        const tone = 67 + 26 * Math.sqrt(1 - d) + light * 22 + 6 * chance(i, j);
        const cover = pixels[at + 3] && join ? smooth(a / join) : 1;
        pixels[at] = mix(pixels[at], tone + silver * 88, cover);
        pixels[at + 1] = mix(pixels[at + 1], tone + 2 + silver * 115, cover);
        pixels[at + 2] = mix(pixels[at + 2], tone + 19 + silver * 110, cover);
        pixels[at + 3] = 255;
      }
    }
  }

  // Thenar, thumb and heel of the hand. The thumb tucks across the palm behind the index finger.
  const thumb = smooth((time - .28) / .68);
  const x = 146 + 16 * thumb;
  const y = 326 - 25 * thumb;
  stroke(179, 340, x, y, 22, 11);
  stroke(x, y, 115 + 22 * thumb, 314 - 29 * Math.sin(Math.PI * thumb) - 16 * thumb, 11, 8, .4);
  stroke(207, 355, 135, 359, 24, 19);
  stroke(213, 357, 146, 360, 21, 18, .63);
  for (const finger of hand.fingers) {
    const points = fingerAt(finger, time);
    for (let i = 1; i < points.length; i++) {
      const [a, b, r] = points[i - 1];
      const [u, v, end] = points[i];
      stroke(a, b, u, v, r, end, i === 1 ? .6 : .38);
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } }).resize(hand.width * hand.density).blur(.46).raw().toBuffer();
}
