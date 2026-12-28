import { chance, mix } from '@daoyuan/world-map/ui/tooling';
import { across, brush, fill, ivory, line, lock, round } from './coat';

const sky = '#afc2c2';
const deep = '#172537';

/** Broken lines across the folds of bare skin, with a thin light edge on one side of each. */
function creases(y: number, radius: number, count: number) {
  for (let i = 0; i < count; i++) {
    const start = -radius + (radius * 1.3) * chance(i, 2);
    const end = start + (.24 + .8 * chance(i, 4)) * (radius - start);
    const high = y + (i - count * .5) * 3;
    const low = high + 15 * (chance(i, 3) - .44);
    const crease = `M${start} ${high}Q${(end + start) / 2} ${low} ${end} ${high - 2}`;
    line('#3920269b', 1.5 + 1.5 * chance(i, 8), crease);
    brush.translate(0, 1.5);
    line('#ffe0ad71', .6 + .8 * chance(i, 1), crease);
    brush.translate(0, -1.5);
  }
}

/** The flat, worn end of a nail, in the shadow of the last knuckle. */
function nail() {
  const shape = 'M-15 28Q-6 17 10 23C20 26 17 48 15 56Q4 67 -12 62C-17 55 -21 40 -15 28Z';
  line('#1e1e23', 3.3, shape);
  fill(across(-19, 45, 15, 38, '#432e29', '#937e6d', '#484341', '#35353d', '#1c1e2b'), shape);
  fill(across(-12, 56, 10, 64, '#fbd693', '#ad8961', '#885133', '#473132'), 'M-15 55Q-1 59 16 51L15 57Q-1 68 -13 62Z');
  line('#ffe0a4', 1.7, 'M-13 60L-9 61M-6 62Q2 62 9 59');
  line('#f9dfadac', 2, 'M-12 48Q-16 34 -9 27M-3 25L1 24');
  for (let i = 0; i < 12; i++) {
    const x = -10 + 1.9 * i;
    line(i % 2 ? '#3626317c' : '#f3d3a536', .85, `M${x} ${28 + chance(i) * 7}q-1 14 2 ${17 + 9 * chance(i, 3)}`);
  }
}

function tip(thumb: boolean) {
  const flesh = 'M-27 -5Q-33 3 -28 25C-24 38 -30 53 -19 71Q-10 86 3 86C21 86 29 67 28 48Q26 33 28 28Q36 0 25 -9Z';
  fill(across(-30, 25, 29, 35, '#b57849', '#824d3c', '#4f3833', '#392d32', '#685144'), flesh);
  fill(across(1, 43, 13, 86, '#713f2d00', '#bb7852aa', '#edaa66'), 'M-24 37Q-20 85 15 77L25 65Q16 93 -5 85Q-26 76 -24 37');
  line('#352831', 3.6, 'M-28 13Q-22 32 -25 49M26 33Q32 57 21 73Q12 88 0 86');
  line('#ffd790', 2.7, 'M-22 62Q-14 82 0 84M14 78L20 72');
  fill('#8b5943a6', 'M21 30Q32 38 23 64Q12 72 8 75Q17 60 18 49L11 42Z');
  lock(-19, -4, -5, 43, 16, 6, '#48313498', '#fff0bf90', '#8c5944', '#d69d6485');
  line('#c49f72', 2.3, 'M-27 15L-26 6M-24 51L-26 38M-22 63L-23 58');
  line('#837c6c', 1.15, 'M26 34Q31 46 25 60');
  creases(13, 24, 4);
  brush.save();
  if (!thumb) {
    brush.translate(-14, 5);
    brush.scale(.65, 1.1);
  } else brush.translate(-4, 3);
  nail();
  brush.restore();
  for (let i = 0; i < 5; i++) {
    const x = i * 3;
    line('#3f252852', 1.5, `M${x + 3} ${77 - x * .4}q${8 - i} -4 8 ${-10 - x}`);
  }
}

/** In the open hand the index hangs almost straight. The last joint turns towards the thumb last. */
export function index(grip: number) {
  brush.save();
  brush.translate(-88, -162);
  const bend = mix(.21, -.276, grip);
  brush.rotate(bend);
  const bone = 'M-34 -17C-38 -1 -34 30 -29 43Q-26 58 -31 81C-35 119 24 131 32 104C35 91 28 78 32 55Q35 37 39 21L31 -21Z';
  fill(across(-31, 31, 36, 40, '#d2aa6b', '#9c6b47', '#594035', '#433336', '#322a2d', '#644337'), bone);
  fill('#322630a6', 'M0 9Q31 0 36 -11L28 66L23 78L12 62L15 34Q-4 23 -21 23Z');
  line('#261f26', 3.8, 'M37 16Q28 57 30 78M-33 21Q-24 48 -30 75');
  lock(13, 11, -10, 51, 19, 6, '#4633308e', '#af7e558f', '#70544289');
  lock(-7, -6, -22, 68, 43, 13, '#704533b8', '#cd884995', '#f1c47b8b', '#4d342d78');
  lock(-29, -10, -6, 77, 15, 6, '#fff2bdc5', '#e9af61a1', '#ecd595');
  lock(17, 4, 11, 50, 18, -4, '#653830cc', '#82483b', '#cca17374');
  line(ivory, 3.2, 'M-33 20L-29 40M-30 60L-32 78');
  brush.translate(0, 94);
  brush.rotate(mix(-.12, -.703, grip * (.72 + .28 * grip)) - bend);
  tip(false);
  creases(-4, 26, 7);
  lock(-24, -19, -9, 38, 12, 2, '#ffe8adb9', '#ad8259', '#58423b8a');
  brush.restore();
}

/** Turn the fleshy pad inwards while the nail still catches the sun. */
export function thumb(grip: number) {
  brush.save();
  brush.translate(214, -163);
  const swing = mix(.49, .919, grip);
  brush.rotate(swing);
  brush.scale(1, mix(.75, 1, grip));
  const pad = 'M-49 -54Q-85 24 -54 71Q-42 95 -40 137Q-32 176 -9 172C21 178 37 166 42 142Q48 115 59 95C79 58 83 22 70 -45Z';
  fill(across(-58, 48, 65, 88, '#302635', '#563631', '#a66a45', '#795542', '#3c3434', '#213344'), pad);
  line('#1e2430', 4.6, 'M-57 57Q-39 96 -39 135');
  fill('#d2a9714a', 'M-20 53Q3 42 8 19Q25 61 10 95L14 121L-24 125Q-31 94 -46 75Z');
  line('#b38355b9', 3.8, 'M-38 78L-30 107M28 54L17 123');
  lock(-12, 21, -27, 80, 38, 16, '#cca37895', '#a4684194', '#673931c9', '#332c359f');
  lock(31, 64, 13, 69, 28, -4, '#573c32ac', '#a66f3fa0', '#cf9551aa');
  lock(4, 47, 21, 48, 22, -14, '#65372bc9', '#d89762a3', '#fcc98068');
  brush.translate(0, 145);
  brush.rotate(mix(.46, .893, grip) - swing);
  brush.scale(1.38, 1.34);
  tip(true);
  creases(-5, 25, 7);
  lock(21, -23, 10, 45, 15, -3, '#a9734daa', '#352e3099', '#ecc17e55');
  line(sky, 1.5, 'M29 12L27 28');
  brush.restore();
}

/** The little finger folds away first. Each of the other two shows a little more of the palm. */
export function curled(x: number, y: number, size: number, turn: number) {
  brush.save();
  brush.translate(x, y);
  brush.scale(size * .88, size);
  brush.rotate(turn);
  const knuckle = 'M-33 -42C-40 9 -45 45 -33 87Q-27 128 3 131Q38 132 51 90Q57 62 46 29L41 -38Z';
  line(deep, 5, knuckle);
  fill(across(-40, 40, 51, 61, '#805b42', '#684135', '#4c3531', '#372e33', '#182536'), knuckle);
  fill(round(-11, 135, 66, '#aa7651', '#694536', '#433433', '#25253100'), 'M-34 74Q-42 26 16 48Q54 54 47 83Q37 131 3 129Q-27 120 -34 74');
  line('#cb8e58', 2.25, 'M-29 98Q-19 128 5 128M-35 78L-33 91');
  line('#e5bb8588', 1.7, 'M-4 127Q7 131 16 126M-32 89L-28 100');
  line('#231e28a6', 2.1, 'M-19 78Q-4 69 21 74M-23 89Q-5 81 15 88M11 98Q27 98 35 104');
  line('#d4a87c9d', 1.3, 'M-23 80L-15 75M-19 94Q-5 88 2 90M20 94L28 95');
  lock(-12, 28, -14, 55, 31, 12, '#271e29bb', '#9f6945a3', '#e4b17f73');
  creases(67, 27, 4);
  lock(-11, 7, -12, 57, 46, 11, '#33222ca6', '#624339d9', '#d49356a8', '#8e5c4170');
  lock(22, 24, 1, 52, 21, -9, '#463435a6', '#5f3935aa', '#805342');
  brush.restore();
}
