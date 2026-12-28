import { chance, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { brushes } from '../kit/brush';

/** One wet brush for both coats. The small drawings take just the upper corner of the paper. */
export const fine = 3;
export const { brush, cell, across, round, dab, glow, line, fill } = brushes(...WONDERS.ape.hand.size, fine);
export const ivory = '#fff2c9';
export const dark = '#202331';

/** A curved lock of hair. Break the tip into uneven, tapered strokes of shade and sunlight. */
export function lock(x: number, y: number, dx: number, dy: number, width: number, bow: number, ...colours: string[]) {
  const length = Math.hypot(dx, dy);
  const nx = -dy / length;
  const ny = dx / length;
  const count = 6 + Math.round(width * 1.15);
  for (let i = 0; i < count; i++) {
    const s = (chance(i, 2) - .5) * width;
    const start = .28 * (chance(i, 9) - .55);
    const end = .54 + .58 * chance(i, 8);
    const w = (.55 + 2.8 * chance(i, 3)) * Math.min(1, width / 11) * (i < count / 3 ? 2.4 : .75);
    const u = x + dx * end * .52;
    const v = y + dy * end * .52;
    const bend = s * .81 + bow * (.68 + .59 * chance(i, 6));
    const tip = s * .43 + width * .23 * (chance(i, 5) - .5);
    brush.fillStyle = colours[i % colours.length];
    brush.beginPath();
    const a = x + start * dx + nx * s;
    const b = y + start * dy + ny * s;
    brush.moveTo(a, b);
    brush.quadraticCurveTo(u + nx * (bend - w * .8), v + ny * (bend - w * .8), x + dx * end + nx * tip, y + dy * end + ny * tip);
    brush.quadraticCurveTo(u + nx * (bend + w * .55), v + ny * (bend + w * .55), a, b);
    brush.fill();
  }
}
