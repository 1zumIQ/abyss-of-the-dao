import { chance, clamp, mix, TURN } from '@daoyuan/world-map/ui/tooling';
import { across, brush, dab, fill, glow, line, round } from './brush';

const edge = '#546c96';
const moon = '#fbfdff';

/** Broken points of white along a curved edge of fur, following its grain. */
function fluff(x: number, y: number, w: number, h: number, from: number, to: number, ink: string) {
  for (let i = 0; i < 22; i++) {
    const a = mix(from, to, chance(i, 18));
    const [u, v] = [x + w * Math.cos(a), y + h * Math.sin(a)];
    const reach = 2 + 4 * chance(i, 74);
    line(ink, .44 + 1.2 * chance(i, 3), `M${u} ${v} l${Math.cos(a + .87) * reach} ${Math.sin(a + .9) * reach}`);
  }
}

function ear(x: number, y: number, tilt: number, far: boolean) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(tilt);
  // As the ears go round the rim they fold a little towards the reader.
  brush.scale(far ? -.9 : 1, (far ? .89 : .95) - .09 * Math.sin(tilt) ** 4);
  const leaf = 'M-6 2 C-9 -9 -16 -34 -6 -45 Q0 -52 5 -43 C14 -26 6 -8 5 3Z';
  line('#627ca9ac', 2.5, leaf);
  fill(across(-12, -18, 10, -16, '#9fbbdd', '#ecf5ff', '#fffffc', '#c3d3ef', '#829ec7'), leaf);
  fill(across(-8, -42, -2, 2, '#c5808d', '#e2a5ad', '#f0bfc3', '#e9e5ef'), 'M-4 -1 Q-12 -16 -7 -37 C-5 -45 0 -44 2 -34 Q5 -14 -4 -1');
  fill('#ffeee3b0', 'M-6 -6 L-4 -27 -3 -18 Q2 -25 -3 -39 Q6 -23 -6 -6');
  line(moon, 2.3, 'M-9 -30 Q-8 -46 -1 -46 M-8 -13 L-6 -4');
  line('#f2f5fdc0', 1.2, 'M6 -36 Q10 -30 6 -15 M7 -18 L2 -2 M-4 -3 L-5 -12 M-2 -6 L0 -14');
  if (far) fill('#8ca6d038', leaf);
  brush.restore();
}

/** The far eye goes round the forehead when the rabbit looks down the shaft again. */
function eye(x: number, y: number, blink: number, size: number) {
  if (size < .06) return;
  brush.save();
  brush.translate(x, y);
  brush.scale(size, 1);
  glow('#b1889860', 0, .5, 9, 8);
  line('#fffef9', 1.35, 'M-6 -3 Q-3 -8 3 -6 M-5 4 Q0 8 4 4');
  if (blink < .94) {
    brush.save();
    brush.scale(1, 1 - blink);
    dab('#483349', 0, 0, 4.7, 5.55, .09);
    dab(round(1, 1, 5, '#44223a', '#7f3e55', '#ad6472'), 0, .8, 4.15, 4.5);
    dab('#2e2840', -.38, -.55, 3.15, 4.18);
    dab('#ffffff', -1.9, -2.4, 1.72, 1.52);
    dab('#ffdeb0', 2, 2.3, .9, .71);
    brush.restore();
  }
  line('#47354e', 1.7, `M-5.5 0 Q-2 ${mix(-10, 4, blink)} 5.8 -.6`);
  brush.restore();
}

/** Two cheek tufts, a short muzzle and the small gold flower between the brows. */
export function head(x: number, y: number, nod: number, front: number, blink: number, left: number, right: number) {
  brush.save();
  brush.translate(x, y);
  ear(-6 - front * 4, -14, left, true);
  ear(8 + front * 1.4, -15, right, false);
  brush.rotate(nod);
  const nose = mix(-25, 0, front);
  const cheek = `M-26 -1 Q-24 -22 -3 -23 Q9 -24 17 -16 L16 -19 Q26 -11 26 -1 L29 4 26 4 30 8 26 9 28 11 Q15 23 -2 22 Q-16 23 -25 14 L-23 13 Q-31 10 ${mix(-28, -26, front)} 4Z`;
  line('#6883a9bc', 2.15, cheek);
  fill(round(-9, -11, 41, '#fffef8', '#f5faff', '#e6eef8', '#abc4e6', '#82a1cc'), cheek);
  fill('#f7fbffee', `M-22 -8 Q-17 -21 -2 -22 L-7 -25 Q0 -24 6 -20 L5 -23 Q14 -20 18 -13 Q0 -19 -9 -9 Q-17 -9 ${nose} 7 L-27 3Z`);
  fill('#f4f8ffb0', 'M5 17 L19 5 17 10 26 6 22 13 27 10 Q20 20 -1 20Z');
  fill('#8da7d075', 'M11 -14 Q27 -3 19 5 L21 0 15 6 19 -4Z M-8 19 Q8 22 23 10 L18 16 22 16 Q10 23 -8 19');
  fluff(-1, -2, 24, 20, -2.92, -1.46, '#fffef8bc');
  fluff(7, -.5, 18, 15, .03, 1.67, '#f9fdffb0');
  line(moon, 2.35, 'M-26 -1 Q-23 -18 -10 -20 M-14 15 Q-7 20 -4 18 M-25 8 L-24 12');
  const near = mix(-8.2, 12.3, front);
  for (const side of [-1, 1]) {
    const at = side === 1 ? near : -29 + front * 17;
    const size = side === 1 ? 1 : clamp((front - .16) * 1.45);
    if (!size) continue;
    glow('#edac9c91', at + side * 3, 7, 10 * size, 5);
    eye(at, 1, blink, size);
  }
  const brow = mix(-16.5, 0, front);
  fill('#d9ae73', `M${brow} -5 q-4 -7 0 -10 q4 3 0 10 m-1 -1 q-6 -1 -5 -5 q4 0 5 5 m2 0 q6 -1 5 -5 q-4 0 -5 5`);
  dab('#fff6cb', brow, -10, .92, 1.67);
  brush.translate(nose, 8.3);
  for (const side of [-1, 1]) {
    if (side === -1 && front < .3) continue;
    dab('#fffef9dc', side * 4, 2.3, 5.7, 4.2);
    brush.save();
    brush.scale(side, 1);
    line('#a77986', 1.1, 'M0 1 Q1 5 4 3');
    line('#fffdfdf0', .85, 'M7 1 Q19 -1 30 2 M8 3 Q16 3 23 7');
    brush.restore();
  }
  fill('#995973', 'M-3.3 -.8 Q0 -3 3.3 -1 Q2 1 0 2 Q-2 2 -3.3 -.8');
  line('#ffc7bb', 1.1, 'M-2 -1 L1 -1');
  brush.restore();
}

/** The shoulders follow the head, the haunch stays on the same stone. */
export function body(x: number, y: number, front: number, tuck: number) {
  const foot = 137;
  const back = 125 - 7 * tuck;
  const tail = 133 - 5 * tuck;
  const base = 118 + 10 * tuck;
  dab(round(tail - 4, base - 4, 17, moon, '#e2ecfc', '#9cb6da', '#688ab4'), tail, base, 11, 11);
  fluff(tail, base, 9, 9, -2, 1, '#f5faffb0');
  const coat = `M${x - 13} ${y - 5} Q${x - 33} ${y + 18} ${x - 22} 122 Q${x - 19} 142 106 ${foot} Q${back + 22} 137 ${back} 101 Q${x + 19} ${y - 7} ${x + 12} ${y - 11}Z`;
  line(edge, 2, coat);
  fill(across(x - 21, 113, back, 96, '#abc0df', '#f5fbff', '#d4e2f7', '#93aed6', '#708db2'), coat);
  fill('#fbfcffd4', `M${x - 17} ${y + 5} Q${x - 25} 114 90 127 Q79 126 78 120 L80 125 Q${x - 27} 113 ${x - 17} ${y + 5}`);
  glow('#445a9790', x, y + 1, 26, 20);
  const knee = 111 - 5 * tuck;
  dab(across(knee - 9, 105, knee + 8, 137, '#edf5ff', '#dfeafb', '#acc3de', '#758fb0'), knee, 119, 17.5, 16.6);
  fluff(knee, 120, 16, 15, -2.64, -.14, '#f0f8ff87');
  line('#fafcfe', 1.45, `M${knee - 13} 110 q4 -10 17 -7 M${knee + 5} 104 l4 2`);
  fill('#8ca9d175', `M${knee - 4} 127 q17 -4 17 -14 l-4 3 1 -6 q9 10 3 16 l-1 -4 -6 7 3 -6 -12 6`);
  dab(across(0, 127, 1, 139, '#f6fbff', '#d4dff5', '#7d94b8'), knee - 10, 133, 17, 6, -.06);
  if (tuck > .88) return;
  brush.save();
  brush.translate(x, y + 3);
  brush.rotate(.18 * (1 - front));
  const band = 'M-18 -5 C-7 0 13 -2 18 -12 L19 -6 Q0 8 -19 0Z';
  fill('#994e5f', band);
  line('#efb082', 1.1, 'M-16 -4 Q4 1 16 -9');
  brush.translate(-14 + 12 * front, 1);
  fill(across(-2, 0, 17, 14, '#90495d', '#c9635d', '#b46365'), 'M0 0 Q13 1 18 9 L13 8 15 11 Q6 10 0 0 M0 0 Q6 6 4 15 L0 12 -2 14Z');
  dab('#a06252', 0, 1, 5.6, 5);
  for (let i = 0; i < 5; i++) {
    brush.rotate(TURN / 5);
    dab('#f7cc87', 0, -3.4, 2.2, 2.9);
  }
  dab('#fffee0', -1, -1, 2, 2);
  brush.restore();
}

/** Foreleg to grip. The paw is painted over what it holds. */
export function arm(x: number, y: number, u: number, v: number, near: boolean) {
  const bow = mix(x, u, near ? .63 : .53);
  const low = near ? Math.max(y, v) + 10 : mix(y, v, .45);
  const path = `M${x} ${y} Q${bow} ${low} ${u} ${v}`;
  line(near ? '#617ca0cb' : '#496791', 15.5, path);
  line(across(u, v, x, y, near ? '#dae9fc' : '#9ab0d0', near ? '#f4f9ff' : '#bad3ee', near ? '#c3d5eb' : '#7193bf'), 13, path);
  line(near ? moon : '#dbeafc', 2.4, `M${x} ${y - 4} Q${bow} ${low - 5} ${u} ${v - 3}`);
  if (near) {
    dab(round(x, y, 11, '#e5eefc', '#d2e1f8', '#c9dbf500'), x + 1, y, 11, 10);
    fluff(x, y, 6, 6, -1.3, .7, '#e6f1ffa8');
  }
}

export function paw(x: number, y: number, angle: number) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(angle);
  dab('#617da2', 0, 1, 8.9, 6.8);
  dab(across(-3, -5, 0, 7, moon, '#ecf6ff', '#9cb4d8'), 0, 0, 8.3, 6.4);
  line('#a0afcd', .9, 'M-6.3 -.2 L-8.6 0 M-5 2 L-7.3 2.9');
  brush.restore();
}
