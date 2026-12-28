/** The mortar has the deep blue of the eaves. The crescent and the bindings catch the lamplight. */
import { chance, TURN } from '@daoyuan/world-map/ui/tooling';
import { across, brush, dab, fill, glow, line, round } from './brush';

/** Seen from just above. The pestle goes behind the near lip and in front of the back one. */
export function hollow() {
  dab('#394e72', 0, 0, 30, 8.7);
  dab(across(-27, 1, 23, -2, '#9cbfe0', '#f8fdff', '#d0e1f6', '#a5b9da', '#e3f1ff'), 0, -.8, 29, 7.7);
  dab(across(0, -5.7, 0, 4, '#3b527b', '#4c7199', '#89b0cb'), 0, 0, 25.2, 5.6);
  glow('#ffe0a27d', -3, 3, 22, 6);
  for (let i = 0; i < 21; i++) {
    const x = (chance(i, 4) - .5) * 41;
    dab(i % 3 === 0 ? '#fcfbdb' : '#c9daec', x, chance(i, 5) * 3, 2.2, 1, chance(i, 2) - .5);
  }
}

/** Blue nephrite, cloud scrolls cut shallowly on the belly and a ring of worn gold. */
export function mortar(upsideDown: boolean) {
  const body = 'M-29 0 Q-31 15 -16 23 L-17 27 Q0 34 17 27 L16 23 Q30 16 29 0 C23 8 -22 8 -29 0';
  line('#3c5376', 2.1, body);
  fill(across(-29, 0, 27, 10, '#6e99bb', '#a1c4da', '#7699b9', '#57799e', '#405e86', '#608baa', '#adc9e0'), body);
  fill('#3655848f', 'M-28 6 Q-10 11 27 6 Q26 9 22 10 Q0 15 -28 8 M-24 16 Q-7 24 22 18 L14 25 Q-7 28 -17 22Z');
  fill('#c4edff9e', 'M-24 7 Q-23 15 -14 20 L-19 14 -13 18 -18 8 M24 11 L26 6 28 6 Q26 14 20 17Z');
  line('#e6e5cc', 1.4, 'M-24 10 Q-10 27 -4 16 Q-3 12 -8 13 Q-11 14 -7 16 M24 10 Q12 24 6 17 Q4 13 8 13 L10 15 8 16');
  line('#6886aa', 1, 'M-16 11 Q-10 14 -13 18 M14 17 Q10 14 17 12');
  fill('#eac88e', 'M-5 12 Q-2 19 4 12 Q5 18 0 20 Q-5 19 -5 12');
  line('#fff4cf', 1.3, 'M-4 14 Q-1 22 3 15');
  line('#bfad95', 1.4, 'M-17 23 Q-6 27 16 23');
  line('#eff5ec', 1.3, 'M-18 22 Q-13 24 -4 24 M8 24 L13 23');
  if (upsideDown) {
    dab('#506c93', 0, 27, 17, 4.1);
    dab('#a3bfdd', 0, 28, 16.4, 3.6);
    dab('#6687ae', -1, 27, 13, 2.7);
    line('#f3faff', 1.7, 'M-14 29 Q-5 33 11 30');
    line('#e4f5ffcc', 1.6, 'M17 22 Q24 17 27 10 M5 21 Q14 21 19 18');
    fill('#49658c84', 'M-27 3 Q0 9 28 2 Q7 -2 -27 3');
  }
  fill(across(-29, 4, 29, 4, '#7d8fb0', '#fff5c6', '#cba374', '#ffe0ac', '#a88163', '#e9c59b'),
    'M-30 -1 C-27 8 26 8 30 -1 L29 4 C24 11 -22 11 -29 4Z');
  line('#ebfaff', 1.8, 'M-29 -.4 Q-26 5 -8 5.4 M11 5 Q27 4 29 -.2');
  line('#faf7dec0', 1.2, 'M-28 4 Q-18 9 1 8 M16 7 L24 6');
}

/** An osmanthus-wood handle and a heavy, rounded end. The origin is the centre of the grip. */
export function pestle() {
  const shaft = 'M-4 -25 Q-8 -32 0 -34 Q8 -33 4 -25 Q3 0 5 16 C12 34 7 39 -1 39 Q-12 38 -6 17 Q-3 11 -4 -25';
  line('#504e64', 2.2, shaft);
  fill(across(-6, 0, 6, 0, '#a37656', '#fff2ca', '#d1a068', '#94694f', '#69505a', '#eab785'), shaft);
  fill('#8a684d', 'M-3 -28 L-1 -32 4 -30 2 -22 0 -13 0 -25Z M-1 14 Q-7 28 -4 35 L-5 23Z');
  line('#fdf1c9', 1.7, 'M-4 -28 Q-6 -32 0 -33 M-2 -18 L-3 8 M-5 22 Q-9 37 -1 37');
  for (const y of [-24, -20, 12, 16]) {
    dab('#715646', 0, y + 1, 5.6, 2.1);
    dab(across(-5, 0, 4, 0, '#db9757', '#fffad9', '#eeb267', '#a87a56'), 0, y, 5.7, 1.7);
  }
  dab(round(-.8, -32, 5, '#fcf9df', '#98d5de', '#497595'), 0, -31, 4.1, 4.2);
  dab('#ffffff', -1, -32, 1.55, 1.1);
}

/** Six unequal, translucent blades around a small heart, in successive turns as they fall. */
export function blossom(turn: number) {
  brush.save();
  brush.translate(80, 80);
  glow('#e1efffc0', 0, 0, 77, 76);
  brush.rotate(turn);
  brush.scale(1, .38 + Math.abs(Math.cos(turn)) * .62);
  brush.rotate(turn);
  for (let i = 0; i < 6; i++) {
    brush.save();
    brush.rotate((i + .05 * chance(i)) * TURN / 6);
    brush.scale(.68 + .3 * chance(i, 2), .75 + .32 * chance(i, 3));
    const petal = 'M-2 1 L-18 -20 -21 -41 -10 -64 9 -45 13 -30 Q15 -14 -2 1';
    line('#e0eeffef', 4, petal);
    fill(across(-19, -38, 17, -26, '#ffffffff', '#f4faffee', '#c2d9ffa6', '#f6faffff'), petal);
    fill('#fbfdffeb', 'M-9 -60 L-3 -8 -10 -26 -17 -23');
    line('#ffffff', 2.5, 'M-2 -4 L-5 -44 M-11 -62 L-18 -49');
    brush.restore();
  }
  dab('#ffefc6', 0, 0, 11.5, 10);
  dab('#ffffff', -3, -3, 6, 6);
  brush.restore();
}
