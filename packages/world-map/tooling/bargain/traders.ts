import { mix, TURN, WONDERS } from '@daoyuan/world-map/ui/tooling';

/** At twice the scale of the street tracing. Each drawing starts at the soles of the shoes. */
const { cell } = WONDERS.bargain;
export const paper = new OffscreenCanvas(cell[0] * 4, cell[1] * 4);
export const pen = paper.getContext('2d', { willReadFrequently: true })!;
pen.scale(2, 2);
pen.lineCap = 'round';
pen.lineJoin = 'round';

const [ink, hair, bronze, gold, sun, red] = ['#202b32', '#18232d', '#94632d', '#e1aa54', '#fff1bf', '#ac3426'];
const [mist, jade, sea, wine] = ['#e2e5d8', '#478485', '#1c4150', '#60292a'];

type Paint = string | CanvasGradient;
function silk(x: number, y: number, width: number, down: number, ...colours: string[]) {
  const wet = pen.createLinearGradient(x, y, x + width, y + down);
  colours.forEach((colour, i) => wet.addColorStop(i / (colours.length - 1), colour));
  return wet;
}
export function mark(path: string, paint: Paint, width = 0) {
  if (width) {
    pen.strokeStyle = paint;
    pen.lineWidth = width;
    pen.stroke(new Path2D(path));
  } else {
    pen.fillStyle = paint;
    pen.fill(new Path2D(path));
  }
}
function dab(x: number, y: number, w: number, h: number, paint: Paint, tilt = 0) {
  pen.fillStyle = paint;
  pen.beginPath();
  pen.ellipse(x, y, w, h, tilt, 0, TURN);
  pen.fill();
}
export function bloom(x: number, y: number, w: number, h: number, colour: string) {
  pen.save();
  pen.translate(x, y);
  pen.scale(w, h);
  const soft = pen.createRadialGradient(0, 0, 0, 0, 0, 1);
  soft.addColorStop(0, colour);
  soft.addColorStop(1, colour.slice(0, 7) + '00');
  dab(0, 0, 1, 1, soft);
  pen.restore();
}

/** A brush of tied hair for the buyer. The shopkeeper has a folded black cap and a forked beard.
 * The line of the brow, both ears, the nose and the knot turn at different rates. */
export function face(shop: boolean, turn: number, nod: number, surprise: number, wind: number, flick: number) {
  pen.save();
  pen.rotate(nod);
  const f = Math.max(0, 1 - turn * turn);
  const side = turn < 0 || (turn === 0 && shop) ? -1 : 1;
  const knot = -8 * turn;
  const edge = shop ? -15 : -13;
  const skin = silk(-10, -8, 23, 16, sun, '#f6d39a', '#d99967', '#995333');
  mark('M-7 4L-9 20L3 25L11 17L7 4', '#a66544');
  if (!shop) {
    const fall = -25 - 54 * wind;
    const tip = 54 - 48 * wind + flick * 7;
    mark(`M-5 -9Q-15 -14 -19 5Q-21 ${tip - 12} ${fall - 11} ${tip}
      Q${fall + 10} ${tip - 1} -12 15L-20 37L-1 12Z`, hair);
    mark(`M-12 -6Q-17 ${tip} ${fall} ${tip - 3}`, '#677479', 1.5);
    mark(`M-12 -6Q-19 ${tip - 14} ${fall - 18} ${tip - 6}`, ink, 1.1);
  }
  dab(-turn * 2, -4, 18, 20, hair);
  // Cheek in profile and the second ear as the face comes round.
  pen.save();
  pen.scale(side, 1);
  const yaw = turn * side;
  pen.scale(1 + (shop ? .09 : 0) + f * .065, 1);
  mark(`M${-13 + yaw * 9} -11 Q3 -22 14 -12L15 -2L${15 + 4 * yaw} 3L14 5
    Q14 14 ${yaw * 9.5} 16 Q-12 16 -13 -2Z`, skin);
  dab(-13 + 11 * yaw, 3, 3.5, 5, '#d99568', -.3);
  if (f > .3) dab(14, 2, 2, 4, '#b5744d');
  mark(`M${-13 + yaw * 8} -10Q-14 6 ${-11 + yaw * 8} 10L${-11 + yaw * 8} -7L6 -15L16 -9L13 -20H-12`, hair);
  if (!shop) {
    mark(`M-13 -17Q1 -19 17 -12Q${13 - yaw} -11 14 1L${8 + yaw * 4} -11L-8 -12L-18 -4Z`, ink);
    mark(`M-14 -15Q1 -13 15 -14M-13 -12L${-11 + yaw * 6} 7`, '#576873', 1.2);
  }
  const eye = (x: number, width: number, sign: number) => {
    if (width < .6) return;
    const lifted = -5 - 3.3 * surprise;
    mark(`M${x - width} ${lifted - sign} Q${x} ${lifted - 2} ${x + width} ${lifted + sign}`, hair, 2.4);
    dab(x, -.5, width, 1.4 + surprise * 1.7, '#462b23', -.08 * sign);
    dab(x + .85 * yaw, 0, 1.9, 1.6 + surprise * 1.3, '#171e25');
    if (surprise > .45) dab(x - .9, -1.3, 1, .9, sun);
  };
  eye(mix(-6.1, 9.5, yaw), 3.7, 1);
  eye(6.1 + yaw * 8, 3.7 * f, -1);
  mark(`M${13 * yaw} -2l2 7 -3 1`, '#985038', 1.2);
  mark(`M${14 * yaw} -2l.9 5`, '#ffdd9f', 1.35);
  dab(10 * yaw + 1, 10, 3.3, 1 + 1.6 * surprise, '#70362b');
  if (shop) {
    const end = 9 * yaw - 17 * wind;
    mark(`M-12 4Q-5 15 ${11 * yaw} 12Q11 15 15 5Q13 23 ${end + 3} 27L${end + 3} 22L${end - 4} 30Q-14 15 -12 4`, ink);
    mark(`M${10 * yaw} 7Q-2 7 -12 14M${10 * yaw + 2} 7L14 13`, hair, 3.4);
    mark(`M-8 12Q-1 18 ${end - 2} 24M${6 * yaw} 16L${end + 2} 22`, '#847769', 1.3);
  }
  pen.restore();

  pen.save();
  pen.translate(knot, edge);
  if (shop) {
    mark('M-12 7L-14 -11Q-14 -15 -7 -16L11 -15L15 -4L13 7Z', ink);
    mark('M-11 -12L-6 -15L8 -14L12 -9L0 -12Z', '#77766a');
    mark('M-15 -4Q0 -7 16 -3L17 3L-15 2Z', '#804528');
    mark('M-14 -4Q0 -6 15 -3', gold, 1.7);
    dab(8 * turn, -2, 3.5, 3.8, sun);
    dab(8 * turn, -2, 2.5, 2.8, jade);
  } else {
    dab(0, -11, 9, 8.5, hair);
    mark('M-7 -13Q-5 -19 3 -18M-10 0Q-4 -5 6 -4', '#798c8b', 1.7);
    mark('M-10 -10L12 -10L14 -1L-10 -3Z', red);
    mark('M-10 -10L10 -10M-14 -4L14 -7', gold, 1.7);
    dab(-14, -4, 2.6, 2.6, sun);
    const x = -30 - 51 * wind;
    const y = 15 - wind * 4 + 11 * flick;
    mark(`M-3 -9C-23 -17 ${x + 16} ${y + 5} ${x - 13} ${y} Q${x - 2} ${y + 5} ${x + 4} ${y + 3} Q-15 -4 -3 -4Z`, red);
    mark(`M-6 -8C-24 -12 ${x + 15} ${y + 8} ${x - 9} ${y + 4}`, '#f69752', 1.6);
    mark(`M-7 -8Q-14 14 ${x - 7} ${y + 9 - 5 * flick}`, '#b43926', 2.2);
  }
  pen.restore();
  pen.restore();
}

/** Padded boots and long outer panels. On the first kick one foot misses the blade. */
export function skirt(shop: boolean, hip: number, high: number, wind: number, flick: number, kick: number) {
  for (const s of [-1, 1]) {
    const x = s * 16 - (s < 0 ? kick * 17 : 0);
    const y = (s < 0 ? 2 : -2) - Math.max(0, -s * kick) * 23;
    const knee = s * 13 + (72 - high) * 1.15;
    mark(`M${hip} ${-high} L${knee} ${-high / 2 + y / 2 - 5} L${x} ${y - 6}`, ink, 14);
    mark(`M${hip + 2} ${-high} L${knee + 4} ${-high / 2 + y / 2 - 5} L${x + 1} ${y - 15}`, shop ? '#946143' : '#526573', 6);
    pen.save();
    pen.translate(x, y);
    mark('M-7 -23L8 -22L6 -8L17 -6Q22 -3 18 0H-7Z', hair);
    mark('M-6 -21L7 -20M-6 -18L7 -15M-6 -1L17 -1', '#ba965e', 1.7);
    mark('M6 -7L16 -6', '#9eaaa1', 1.3);
    pen.restore();
  }
  const tip = -32 - 61 * wind;
  const hem = -12 - (high * .47 + 7 * flick) * wind;
  const fold = shop ? silk(-22, -39, 44, 15, wine, '#ac4828', '#e79842', wine)
    : silk(-25, -26, 49, -14, '#253849', jade, '#dae4ce', '#557e80', '#254352');
  mark(`M${hip - 17} ${-high - 3}Q-27 -37 ${tip} ${hem}L-15 -22L-6 -9L20 -15L36 -21L${hip + 16} ${-high - 4}Z`, ink);
  mark(`M${hip - 17} ${-high}Q${tip + 33} -42 ${tip} ${hem - 2}
     Q${tip + 12} ${hem + 1} -6 -31L-12 -14L3 -18L14 -40L18 -17L34 -23L${hip + 17} ${-high}Z`, fold);
  mark(`M${hip - 4} ${-high} Q-11 -27 ${tip + 8} ${hem - 6}L${tip + 28} ${hem - 6}Z
     M${hip + 10} ${-high}Q21 -37 30 -22L22 -20Z`, shop ? '#d16a32' : '#cbd6c9');
  mark(`M${hip + 16} ${-high - 4}Q29 -35 35 -23L18 -17M${tip + 6} ${hem - 5}Q-15 -36 ${hip - 11} ${-high}`, shop ? gold : '#f9ecd1', 1.9);
  mark(`M${hip - 12} ${-high}Q-12 -16 -28 -20L-17 -22L-24 -15Z`, shop ? wine : sea);
}

export function coat(shop: boolean, wind: number, flick: number) {
  const cloth = shop ? silk(-26, -29, 56, 16, gold, '#e08a3f', '#a64323', wine, '#b94d25')
    : silk(-20, -33, 42, 11, '#ffefc9', '#e9ebda', '#a0b6af', '#486978', '#c4d0c5');
  pen.save();
  if (shop) pen.scale(1.23, 1);
  mark('M-20 3Q-16 -9 -24 -30Q-28 -47 -8 -49L8 -49Q27 -43 21 -24L19 -3L24 7L-22 8Z', ink);
  mark('M-18 1L-22 -32Q-22 -45 -6 -48L8 -46Q27 -40 18 -16L17 4Z', cloth);
  mark('M-13 -46L-3 -51L17 -21L15 -12Z', shop ? wine : sea);
  mark('M-11 -48L12 -23L11 -30L-5 -50Z', mist);
  mark('M-15 -5L9 -47L17 -41L-4 -5Z', shop ? '#7c3023' : '#316071');
  mark('M-12 -5L12 -44M-21 -31Q-21 -42 -12 -44', shop ? gold : sun, 2);
  mark('M-15 -16L-7 -12L-18 -23M5 -6L18 -21L16 -10', shop ? '#802d21' : jade);
  mark('M-20 -8L20 -10L20 2L-20 4Z', hair);
  mark('M-20 -6L19 -8M-18 2L20 0', bronze, 2);
  mark('M-18 -3L17 -5', shop ? '#a34229' : '#2c5861', 4);
  dab(9, -4, 5, 5, gold);
  dab(8, -4, 3, 3, shop ? red : '#5ab6ab');
  mark('M5 -6L9 -8L12 -7', sun, 1.6);
  const end = -38 - (shop ? 38 : 55) * wind;
  const drop = 39 + wind * (16 + 12 * flick);
  const fold = 30 - wind * 14 * flick;
  mark(`M-14 -5C-23 24 -49 ${fold} ${end - 8} ${drop - 3}
    L${end + 5} ${drop + 3}C-45 ${fold + 11} -27 31 -9 0`, shop ? gold : red);
  mark(`M-17 -3C-21 22 -50 ${fold + 1} ${end} ${drop}`, shop ? sun : '#de7236', 1.3);
  pen.restore();
}

/** The cuff hangs below the hand even when the hand is high. */
export function sleeve(shop: boolean, x: number, y: number, u: number, v: number, near = true) {
  const direction = u < x ? -1 : 1;
  const length = Math.abs(u - x);
  pen.save();
  pen.translate(x, y);
  pen.scale(direction, 1);
  const down = v - y;
  const cuff = Math.max(4, length - 6);
  const elbow = Math.max(7, down * .55 + 10);
  const hem = Math.max(elbow + 18, down + 23);
  const lit = shop ? '#f7b353' : '#f5efcf';
  const dye = shop ? silk(0, -9, 12, hem, gold, '#b74d28', '#843622', wine)
    : silk(0, -9, 16, hem, '#fff3d2', '#ccd7c9', '#79a4a0', '#295967', sea);
  mark(`M-9 -7Q-2 -17 10 -6L${cuff + 3} ${down - 9}L${cuff + 4} ${down + 8}
    L${cuff - 5} ${hem - 4}L${cuff - 17} ${hem}Q-14 ${hem - 5} -9 -7Z`, ink);
  mark(`M-9 -5Q0 -17 11 -2L${cuff} ${down - 8}L${cuff} ${down + 7}
    L${cuff - 8} ${hem - 6}L${cuff - 16} ${hem - 2}Q-12 ${hem - 11} -9 -5Z`, near ? dye : shop ? wine : '#4a7277');
  mark(`M-6 -6Q5 -10 9 -3L${cuff - 8} ${down - 5}L${cuff * .41} ${elbow}L2 ${elbow - 9}Z`, near ? lit : '#d2b776');
  mark(`M3 ${elbow + 2}L${cuff - 4} ${down + 3}L${cuff - 13} ${down + 15}L${cuff - 14} ${hem - 8}Z`, shop ? '#a34826' : jade);
  mark(`M${cuff - 8} ${down - 6}L${cuff - 5} ${down + 4}L${cuff - 13} ${hem - 4}L${cuff - 6} ${hem - 7}L${cuff + 4} ${down + 5}L${cuff + 1} ${down - 9}Z`, shop ? hair : sea);
  mark(`M${cuff - 5} ${down - 7}L${cuff - 2} ${down + 5}L${cuff - 9} ${hem - 6}M-8 -6Q-3 -12 4 -9`, gold, 1.8);
  mark(`M-6 -7Q-4 -10 2 -9L10 -3M${cuff - 8} ${down - 6}L${cuff + 1} ${down - 8}`, sun, 1.5);
  pen.restore();
}

export function hand(x: number, y: number, angle: number, fingers: number) {
  pen.save();
  pen.translate(x, y);
  pen.rotate(angle);
  dab(3, -1, 8, 6.5, '#81452d');
  dab(3, -2, 7, 5.6, '#e6aa6e');
  mark('M-1 1Q7 -1 11 -6', '#ffd699', 3.1);
  for (let i = 0; i < fingers; i++) {
    const tip = 15 - Math.abs(i - 1) * 2.1;
    const dx = i * 6 - 3;
    mark(`M${i * 2.3} -5L${dx} ${-tip}`, '#7c4735', 4.7);
    mark(`M${i * 2.3 - .5} -6L${dx - .4} ${-tip}`, '#ffd488', 3.1);
  }
  pen.restore();
}
