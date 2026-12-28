/** The monk at the foot of 须弥山. All sizes are in pixels of one cell, lit from the upper left as the stair is. */
import { chance, clamp, mix, MONK_SHEET, TURN } from '@daoyuan/world-map/ui/tooling';
import { give } from '../kit/gpu';

const { width, height, columns, rest, up, stroke, down } = MONK_SHEET;
const FINE = 4;
const canvas = new OffscreenCanvas(width * FINE, height * FINE);
const brush = canvas.getContext('2d')!;
brush.scale(FINE, FINE);
brush.lineCap = 'round';
brush.lineJoin = 'round';

type Ink = string | CanvasGradient;
function wash(x: number, y: number, to: number, below: number, ...colours: string[]) {
  const gradient = brush.createLinearGradient(x, y, to, below);
  colours.forEach((colour, i) => { gradient.addColorStop(i / (colours.length - 1), colour); });
  return gradient;
}
function shape(ink: Ink, path: string) {
  brush.fillStyle = ink;
  brush.fill(new Path2D(path));
}
function line(ink: Ink, size: number, path: string) {
  brush.strokeStyle = ink;
  brush.lineWidth = size;
  brush.stroke(new Path2D(path));
}
function dab(ink: Ink, x: number, y: number, w: number, h: number, lean = 0) {
  brush.fillStyle = ink;
  brush.beginPath();
  brush.ellipse(x, y, w, h, lean, 0, TURN);
  brush.fill();
}

/** The long blue-grey shadows lie flat on the paving, darkest where cloth or straw touches it. */
function shadow(x: number, y: number, w: number, h: number, tilt: number, colour: string) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(tilt);
  brush.scale(w, h);
  const fade = brush.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, colour);
  fade.addColorStop(.55, colour);
  fade.addColorStop(1, '#342a2a00');
  dab(fade, 0, 0, 1, 1);
  brush.restore();
}

/** Wrapped legs, hemp shoes, a smoke-grey robe with an ochre mantle over the near shoulder. */
function habit(lean: number, rise: number, hem: number) {
  shadow(140, 136, 43, 7.5, .075, '#493e3889');
  shadow(115, 134, 29, 5.2, .04, '#423533bb');
  for (const [x, y] of [[103, 132], [126, 135]]) {
    brush.save();
    brush.translate(x, y);
    shape('#4a4140', 'M-6 -23 L8 -19 4 -3 -6 -2Z');
    shape(wash(-7, 0, 4, 0, '#edcc98', '#9f8e77', '#4f4845'), 'M-5 -19 L6 -21 3 -3 -5 -3Z');
    line('#4b4141', 1.3, 'M-5 -10 L4 -6 M4 -13 L-5 -8');
    shape('#2b292a', 'M-5 -6 Q-11 -3 -13 -4 Q-17 -3 -14 0 Q-5 2 5 0 L4 -6Z');
    line('#d7ab75', 1.25, 'M-14 0 Q-10 1 4 .4');
    shape('#9f7f60', 'M-14 -2 Q-13 -4 -6 -4 L-9 -2Z');
    brush.restore();
  }

  brush.save();
  brush.translate(115, 78);
  // The shoulders turn over the planted feet. Long folds sag towards the ankle, a loose corner follows last.
  brush.transform(1, 0, lean * .11, 1 + rise * .08, 0, 0);
  shape(wash(-25, -6, 16, -4, '#ebbf7e', '#a48965', '#514f4b', '#82705a', '#3d3937'),
    'M-22 -29 Q-30 -14 -20 5 Q-22 23 -29 38 L-26 42 Q-14 46 -10 42 L-1 47 Q11 44 15 46 L28 42 Q22 24 20 1 Q32 -32 6 -41 Q-10 -46 -22 -29');
  shape('#55473d', 'M-13 -2 L-12 22 -20 43 -13 42 -6 6 -6 33 0 45 4 44 -1 12 4 15 9 45 17 45 7 23 4 -6Z');
  shape('#e6bf81', 'M-19 7 Q-17 26 -28 38 L-22 38 -12 12Z');
  line('#ddbb85', 1.5, 'M-12 15 L-15 34 M-5 19 L-3 37 M9 31 L12 42');
  shape('#403838', 'M-28 39 Q-17 42 -10 39 L0 43 25 40 26 43 14 46 1 46 -10 42 -21 45Z');
  // The inner collar and the strip of linen folded under it.
  shape('#d6bf94', 'M-22 -28 L-11 -43 7 -42 -12 -11Z');
  shape('#d4a765', 'M-18 -35 Q-27 -30 -27 -17 L-20 -28 -18 -20 -15 -29Z');
  shape('#5d5750', 'M-18 -34 L-12 -26 2 -42 -6 -46Z');
  const tail = 27 - 9 * hem;
  shape(wash(-17, -21, 25, -3, '#ffe397', '#db862e', '#99481d', '#77361c', '#472e29'),
    `M-18 1 C-6 -18 -10 -32 2 -43 Q22 -41 25 -21 Q21 4 24 14 Q${tail} 28 ${tail + 8} 37 Q15 46 1 39 L-6 33 -14 33 -19 27Z`);
  shape(wash(1, 8, 24, 37, '#71311d', '#be6020', '#82421f', '#c27634'), `M-10 17 Q13 15 21 -6 Q15 19 ${tail + 4} 37 Q11 37 -8 24Z`);
  shape('#69321e', `M21 -11 Q7 7 -19 6 L-14 13 2 10 -9 17 Q9 15 17 4 L10 17 22 35 ${tail} 37 19 14Z`);
  shape('#c2752e', 'M-19 28 Q1 25 14 15 L-2 29 9 39 -1 36 -7 32Z');
  shape('#532e24a6', 'M-16 7 Q2 14 13 8 L-4 15 -1 23 -8 16 -14 27Z M3 26 L11 19 Q14 32 28 39 L19 40Z');
  line('#f1be66', 1.2, 'M-18 7 Q8 7 18 -9 M-17 24 L-14 30 -4 32 2 37 M-9 22 Q-6 28 0 31');
  line('#d99a4da9', .9, `M13 40 Q23 40 ${tail + 6} 36 M0 12 Q1 30 10 38 M-8 13 L-6 32 M-14 21 Q11 20 19 10`);
  line('#482c2499', 1.8, 'M13 13 Q14 24 22 31 M-12 8 Q-8 14 -11 25 M-8 32 L-1 35');
  line('#f0ab4c99', 1.4, 'M12 16 Q14 29 25 36 M-12 20 L-12 27 M20 10 Q21 21 24 25');
  shape('#572f24', 'M-18 -3 Q-4 1 19 -9 L20 -2 Q6 6 -18 3Z');
  line('#ad6b30', 1.1, 'M-16 -2 L4 -3 17 -7');
  brush.restore();
}

/** A weathered face, turned three quarters away until the old man looks up. */
function head(x: number, y: number, raised: number, beard: number) {
  brush.save();
  brush.translate(x, y);
  brush.rotate(-.73 * (1 - raised) - .02);
  shape('#72442e', 'M-4 9 L13 18 16 6 7 -1Z');
  const skin = brush.createRadialGradient(-6, -8, .7, -4, -7, 20);
  ['#fff4c8', '#edc187', '#cd8d56', '#915034', '#4f312b'].forEach((ink, i) => { skin.addColorStop(i / 4, ink); });
  shape(skin, 'M-11 -2 Q-11 -14 -1 -14 Q11 -15 12 -3 L11 5 6 13 -3 16 -9 9Z');
  line('#fff4c6', 1.45, 'M-11 0 Q-11 -12 -3 -13');
  shape('#5c3429a8', 'M4 -5 Q12 -4 6 5 L6 9 2 13 -2 8 1 4 -2 0Z');
  for (const side of [-1, 1]) {
    const ear = 10.8 * side + 1.2 * (1 - raised);
    dab('#a65f3c', ear, 4.1, 2.6, 5, .18 * side);
    line('#f8ce91', 1.1, `M${ear - 1.7} 4 q1 -8 3.6 -3 l-1 4`);
  }
  brush.translate(-5 * (1 - raised) - 2 * beard, 2.6 * (1 - raised));
  // Two broken strokes around the brow. The eye is a narrow dark interval with just a fleck of sky in it.
  line('#82503394', .7, 'M-7 -5 Q-1 -3 5 -5 M-6 -3 Q0 -1 3 -3');
  for (const side of [-1, 1]) {
    brush.save();
    brush.scale(side === -1 ? -.72 - .28 * raised : 1, 1);
    shape('#673526', 'M1 2 L3 -1 9 -1 7 5 4 3Z');
    shape('#ebc78e', 'M.4 1 Q4 -3 10 -1 L7 -.5 9 2 Q6 -.5 2 2Z');
    line('#fff8d8', 1.1, 'M1 1 Q5 -2 8 -.5');
    dab('#271f21', 4.5 - side * beard, 2.2, 2.2, .36 + raised * .74, -.09);
    if (raised > .68) dab('#fff0bb', 3.9 - side * beard, 1.9, .65, .5);
    line('#e7ad74', .9, 'M2.9 4 Q5 4 7 3.5');
    line('#753b29', .75, 'M2 6 L5 8.5 M6 5 L8 4');
    brush.restore();
  }
  shape('#824932', 'M0 1 L3 6 -.5 8 -3 6Z');
  shape('#ffd394', 'M-.5 1 L.8 6 -2.6 6.2Z');
  // Loose white whiskers drop under their own weight before the wind takes them.
  brush.translate(0, 8);
  brush.rotate(.5 * (1 - raised) + beard * .25);
  shape(wash(-8, 5, 6, 8, '#ffefbb', '#f4d399', '#c9b694', '#716150'),
    'M-8 -3 Q-9 2 -4 3 L-1 1 3 2 Q8 1 10 -4 Q10 4 7 9 L4 10 Q5 16 -3 23 L-2 16 -5 20 Q-3 15 -7 9 L-9 4Z');
  shape('#624033', 'M-4 1 Q0 4 4 1 L2 3 -2 3Z');
  line('#fff6cf', 1.4, 'M0 -.5 Q-4 -.5 -8 5 M1 0 Q6 -1 8 4 M-6 4 Q-2 9 -4 16 M-2 6 Q1 10 -1 14');
  line('#fff4d4a6', .8, 'M7 6 Q8 14 1 19 M-7 6 Q-2 16 -8 21 M0 10 Q3 16 -2 23');
  brush.restore();
}

/** The near arm carries the high hand. The back of each sleeve hangs well below the wrist. */
function sleeve(x: number, y: number, handX: number, handY: number, near: boolean) {
  brush.save();
  brush.translate(x, y);
  const [to, low] = [handX - x, handY - y];
  const gold = wash(to, low, 7, low + 4, '#e9bd73', '#b77a36', '#883f22', '#62311f');
  const grey = wash(to, low, 7, low, '#dbc6a0', '#947756', '#54483d');
  shape(near ? gold : grey,
    `M-7 -4 Q3 -11 10 0 Q19 22 4 ${low + 17} Q-2 ${low + 27} ${to + 1} ${low + 18} L${to - 2} ${low + 8} ${to + 4} ${low - 4} L-6 7Z`);
  shape(near ? '#773521' : '#4e4036', `M${to + 1} ${low + 16} Q2 ${low + 23} 12 9 Q7 25 0 ${low + 21}Z`);
  shape(near ? '#bc6328' : '#af8a5d', `M${to + 6} ${low + 3} Q8 17 4 2 Q10 16 -3 ${low + 12} L${to + 6} ${low + 9}Z`);
  line(near ? '#74392299' : '#68523fa6', 2, `M${to + 8} ${low + 5} Q8 ${low - 1} 6 6 M${to + 7} ${low + 18} Q4 ${low + 18} 7 14`);
  if (near) {
    shape('#efa849', 'M-7 -2 Q-1 -10 7 -2 L-1 -2 6 1 -2 1 -9 5Z');
    line('#ffdb7d', 1.6, `M-7 -3 Q-2 -9 5 -5 M${to + 3} ${low - 3} Q-2 ${low} 2 6`);
    line('#e5a456', 1.3, `M${to + 6} ${low - 2} l5 21 M${to + 8} ${low + 10} Q2 ${low + 12} 6 12`);
    line('#e69d49', 1.1, `M${to + 7} ${low + 2} Q-1 ${low + 3} 3 6 M0 -2 Q5 -3 8 2`);
  }
  dab('#593526', to + 2, low + 8, 5.2, 11, -.19);
  line('#e5b775', 1.7, `M${to} ${low - 3} q-7 9 3 21`);
  dab('#b5a791', to + .9, low + 2, 5.6, 6.7, -.5);
  brush.restore();
}

function hand(x: number, y: number) {
  dab('#6b3926', x, y + 1, 5.2, 4.1, -.4);
  dab('#d89257', x - 1, y - .4, 4.5, 3.7, -.5);
  for (let i = 0; i < 3; i++) dab('#ffda96', x - 4.1 + i * 1.8, y + .3 - i * 1.1, .75, 2.15, -.35);
  dab('#efb578', x + 1.9, y + .4, 2.7, 1.5, -.9);
}

/** A bamboo pole and a bound fan of twigs. The tips spread and lag as they drag on the stones. */
function broom(x: number, y: number, tip: number, end: number, reach: number) {
  const [knotX, knotY] = [mix(x, tip, .72), mix(y, end, .72)];
  const pole = `M${x} ${y} L${knotX} ${knotY}`;
  line('#4d3425', 3.5, pole);
  line('#af783d', 2.6, pole);
  line('#f3cf81', 1.05, `M${x - .8} ${y} L${knotX - .8} ${knotY}`);
  for (const joint of [.06, .24, .44, .61]) dab('#57361f', mix(x, tip, joint), mix(y, end, joint), 2.2, 1, reach * .5);
  const length = 11 + reach * 5;
  for (let i = 0; i < 84; i++) {
    const s = chance(i, 3) * 2 - 1;
    const edge = tip + length * s;
    const foot = end + 3 * s - 3 * s * s - chance(i, 2) * 2.4;
    const colour = ['#503323', '#684122', '#835228', '#a96d33', '#d19849', '#efbd62'][Math.floor(clamp(chance(i, 5) - s * .28, 0, .99) * 6)];
    line(colour, 2.2 - 1.6 * i / 84, `M${knotX + 2 * s} ${knotY + 2 * s} Q${edge + 8 + 7 * reach} ${foot - 9} ${edge} ${foot}`);
  }
  for (const t of [.72, .75, .81]) {
    const [a, b] = [mix(x, tip, t) + 1, mix(y, end, t)];
    line('#503327', 2.5, `M${a - 4} ${b - 2} l8 4`);
    line('#e4af60', .85, `M${a - 4} ${b - 3} l7 3.5`);
  }
}

function paint(frame: number) {
  const rise = clamp((frame - rest) / (up - rest)) - clamp((frame - stroke) / (down - stroke));
  const reach = Math.max(0, 1 - frame / rest, Math.min(1, (frame - up) / (stroke - up)));
  const held = rise * reach;
  const lean = 1 + reach - .72 * rise;
  const [tip, end] = [81 - 48 * reach - 5 * held, 144 - 17 * reach - 2 * held];
  const [x, y] = [116 + 4 * reach - 9 * rise + 3 * held, 29 + 8 * reach - 3 * rise];
  const [left, lower] = [mix(x, tip, .5), mix(y, end, .5)];
  const [right, upper] = [mix(x, tip, .29), mix(y, end, .29)];
  const [face, chin] = [103 - 9 * reach + 8 * rise, 36 + 4 * reach - 14 * rise];
  brush.clearRect(0, 0, width, height);
  shadow(tip + 5, end, 22, 3.4, .17, '#6546329e');
  line('#5c402945', 2, `M${tip} ${end - 1} L164 139`);
  sleeve(101 - lean * 6, 51 - rise * 9, left, lower, false);
  habit(lean, rise, held);
  sleeve(124 - lean * 5, 46 - rise * 7, right, upper, true);
  // The mala hangs free of the shoulder when he bends.
  for (let i = 0; i < 13; i++) {
    const f = i / 12;
    const [a, b] = [face + 2 + (20 - 5 * rise) * f, chin + 14 + Math.sin(f * Math.PI) * 15 - 3 * f];
    dab('#422821', a, b, 2.08, 2.2);
    dab('#d6984f', a - .64, b - .9, .94, .78);
  }
  broom(x, y, tip, end, reach);
  hand(left, lower);
  hand(right, upper);
  head(face, chin, rise * (1 - reach * .23), held);
}

/** Draw each pose anew at four times its size, then let the edge soften into the same light as the paving. */
export async function draw() {
  const sheet = new OffscreenCanvas(width * columns, height * ((down + 1) / columns));
  const page = sheet.getContext('2d')!;
  page.imageSmoothingQuality = 'high';
  for (let i = 0; i <= down; i++) {
    paint(i);
    page.drawImage(canvas, (i % columns) * width, Math.floor(i / columns) * height, width, height);
  }
  await give(new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer()));
}
