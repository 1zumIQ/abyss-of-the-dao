import { chairSide, clamp, TURN, WEDDING_SHEET } from '@daoyuan/world-map/ui/tooling';
import { give } from '../kit/gpu';

const { rows, steps, pieces, mask, cell, foot, gathered, drop } = WEDDING_SHEET;
const [ink, blue, stone, silk, rust, gold, sun] = ['#192331', '#344552', '#829291', '#b63226', '#681e25', '#dfa150', '#ffe3a0'];
type Paint = string | CanvasGradient;

/** Light from the upper left, with the undersides in the cool light of the ravine. */
export async function draw() {
  const scale = 3;
  const sheet = new OffscreenCanvas(steps * cell * scale, (rows.length + mask.high) * cell * scale);
  const c = sheet.getContext('2d', { willReadFrequently: true })!;
  c.scale(scale, scale);
  c.lineCap = 'round';
  c.lineJoin = 'round';

  function wash(x: number, y: number, w: number, h: number, ...colours: string[]) {
    const paint = c.createLinearGradient(x, y, x + w, y + h);
    colours.forEach((colour, i) => paint.addColorStop(i / (colours.length - 1), colour));
    return paint;
  }
  function fill(path: string, paint: Paint) {
    c.fillStyle = paint;
    c.fill(new Path2D(path));
  }
  function line(path: string, paint: Paint, width = .7) {
    c.strokeStyle = paint;
    c.lineWidth = width;
    c.stroke(new Path2D(path));
  }
  function spot(x: number, y: number, w: number, h: number, colour: string) {
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    const pool = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    pool.addColorStop(0, colour);
    pool.addColorStop(1, colour.slice(0, 7) + '00');
    c.fillStyle = pool;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  /** A soft shadow to the right and two separate dark dabs where the cloth shoes meet the stone. */
  function legs(t: number, stride: number, slope: number, rest = 0) {
    spot(3, 1, 13, 3.7, '#1c283583');
    for (const side of [-1, 1]) {
      const phase = t + (side > 0 ? Math.PI : 0);
      const pace = Math.cos(phase) * stride * (1 - .9 * rest);
      const x = -side * 1.7 + pace * (1 - .5 * Math.abs(slope));
      const up = Math.max(0, -Math.sin(phase)) ** 2 * (4.1 + Math.abs(slope));
      const y = -1.5 - up + side * .85 - pace * slope;
      const knee = x * .5 + 1.6 + up + rest * 2.2;
      spot(x, y + up + 1.4, 5, 1.6, '#162432ac');
      line(`M${-side} -15 L${knee} -9 L${x} ${y}`, ink, 3.5);
      line(`M0 -14 L${knee - .4} -9 L${x - .5} ${y - 2}`, side > 0 ? '#596364' : blue, 2.1);
      line(`M${x - .5} ${y - 5.1} l1.1 3`, '#b1a485', 1.6);
      line(`M${x} ${y} l3 -.2`, '#151d29', 2.35);
      line(`M${x - .8} ${y + 1.1} h3.6`, '#ad9b7f', .5);
    }
  }

  /** Gathered leggings, a cross-collared short coat and two loose ends of the sash. */
  function coat(t: number, far: boolean) {
    const tail = -9 - 2.3 * Math.cos(t);
    const cloth = far ? wash(-5, -21, 11, 4, '#f3c88b', '#9c6440', '#4d3433', '#8c533c')
      : wash(-5, -23, 10, 6, '#a9b6ae', '#56666b', '#293747', '#1c2534', '#485b60');
    fill(`M-6 -9 Q-4 -13 -5 -22 Q-3 -30 4 -28 L7 -24 L5 -17 L7 -10 L0 -11 L-3 -8Z`, ink);
    fill(`M-5 -11 L-3 -17 Q-7 -25 1 -28 L5 -26 L4 -18 L6 -12 Q1 -14 -5 -11`, cloth);
    line('M-4 -23 Q-3 -27 1 -27 L4 -24 M-5 -11 L-2 -14', '#f3d7a8', .9);
    fill('M-4 -26 L1 -27 L5 -19 L1 -21Z', '#e8d7bd');
    line('M-4 -17 L5 -18', rust, 2.7);
    line('M-4 -18 L4 -18.8', '#e65c37', 1.15);
    fill(`M-3 -19 Q-6 -15 ${tail} -13 L${tail - 3} -10 Q-5 -12 -2 -17 L-5 -8 L0 -17`, silk);
    line(`M-3 -18 Q-5 -15 ${tail} -12`, '#ec8145');
  }

  function head(t: number, guide: boolean) {
    fill('M0 -27 L-1 -33 Q2 -38 6 -34 L7 -31 L8 -30 L7 -29 L6 -27 L3 -27 L3 -25Z',
      wash(0, -34, 6, 6, sun, '#c58659', '#884532'));
    fill('M0 -27 Q-5 -32 0 -35 Q4 -38 7 -33 L4 -33 L3 -30 L1 -31 L2 -27Z', ink);
    line('M-2 -33 Q-1 -35 3 -35', '#9a8e78', .9);
    line('M5.6 -31.5 l1 -.1', ink);
    if (guide) {
      fill('M-4 -31 Q-6 -34 -1 -35 L-2 -39 L4 -39 L5 -35 L8 -34 L6 -32Z', ink);
      line('M-3 -34 L5 -35 M-1 -39 H3', '#b89053');
      line('M-3 -33 L5 -34', silk, 1.6);
    } else {
      fill('M-3 -32 Q-1 -38 4 -36 L7 -33 L-3 -30Z', rust);
      line('M-3 -32 Q0 -34 6 -34', '#df4827', 2);
      line('M-3 -33 L1 -34 L3 -34.5', '#ffb562');
      line(`M-2 -32 Q-5 -28 -9 ${-28 + 1.8 * Math.sin(t)}`, silk, 1.4);
    }
  }

  /** The lantern is on a bent bamboo handle. His free hand waves the old man through. */
  function lantern(t: number, bow: number) {
    c.save();
    c.translate(9 + bow * 2, -22 - bow * 5);
    c.rotate(-.09 + .055 * Math.sin(t) - bow * .28);
    line('M0 5 L1 -18 Q6 -20 11 -18 L11 -14', '#553426', 1.25);
    line('M-.4 4 L.5 -18 L10 -18', gold, .55);
    spot(11, -10, 11, 12, '#ff9d4148');
    fill('M7 -14 C4 -13 4 -5 8 -5 L14 -5 Q20 -9 15 -14Z', wash(5, -12, 11, 4, rust, '#ef5725', '#ffa83e', silk, rust));
    line('M8 -14 H14 M8 -5 H14 M11 -4 L10 0', gold, 1.1);
    line('M10 -13 Q8 -8 10 -6', sun, 1.1);
    line('M10 0 l-.5 3', silk, 1.4);
    c.restore();
  }

  function man(t: number, kind: typeof rows[number], rest = 0, bow = 0) {
    const guide = kind === 'guide' || kind === 'bow' || kind === 'lead';
    const stairs = kind === 'climb' || kind === 'lead';
    const far = kind === 'companion' || kind === 'stoop';
    legs(t, 5.9, stairs ? .72 : 0, rest);
    c.translate(0, (guide ? .7 : drop) * rest - .84 * (1 - Math.cos(2 * t)));
    if (guide) lantern(t, bow);
    c.translate(0, -16);
    c.rotate(.23 * bow + .07 * rest + (stairs ? .1 : 0));
    c.translate(0, 16);
    coat(t, far);
    head(t, guide);
    if (stairs) {
      // On the brow of the bridge the knot, nape and the back of the collar turn into view.
      fill('M-1 -33 L6 -34 L5 -27 L0 -27Z', ink);
      line('M-3 -32 L5 -33 M0 -32 Q-4 -29 -5 -25', silk, 1.5);
      line('M-3 -26 Q1 -24 4 -26', '#ead3a3', 1.2);
      line('M-3 -22 L0 -19 M4 -23 L2 -20', '#253444', 1.8);
    }
    if (guide) {
      fill('M-5 -25 L-2 -26 L7 -17 L8 -11 L1 -15Z', wash(-4, -25, 10, 11, '#f76532', rust, silk));
      line(`M4 -23 L8 -20 L9 ${-22 - bow * 3}`, blue, 3.5);
      line(`M9 ${-21 - bow * 3} l2 -2`, '#dca474', 2.3);
      const hand = -6 - 3 * Math.sin(t) + 17 * bow;
      line(`M-2 -24 Q-5 -19 ${hand} ${-13 - 7 * bow}`, blue, 4.2);
      line(`M-3 -25 Q-7 -19 ${hand - 1} ${-14 - 7 * bow}`, stone, 1.3);
      line(`M${hand} ${-13 - 7 * bow} l${bow * 3} ${2 - 5 * bow}`, '#e9b477', 2);
    } else {
      fill('M-5 -25 Q-3 -29 1 -23 L5 -21 L9 -26 L12 -23 Q7 -15 1 -17 L-4 -20Z', blue);
      line('M-4 -25 Q-4 -21 2 -20 L6 -20 L9 -24', stone, 1.7);
      line('M7 -23 L10 -21 M-4 -25 L0 -24', '#dfbe82', .8);
      line('M9 -24 l1 -2', '#e0a571', 2.2);
    }
  }

  /** One basket holds greens, the other is covered. The hoops catch the sun, the bottoms are nearly black. */
  function basket(x: number, y: number, swing: number, greens: boolean) {
    const offset = Math.sin(swing) * 2.25;
    spot(x + offset + 2, 1, 10, 2.6, '#19263568');
    c.save();
    c.translate(x, y);
    c.rotate(-offset / 16);
    line('M-6 12 L0 0 L6 12 M0 0 L-1 14', '#543a29', .9);
    line('M-6 12 L0 0', '#f4cf83', .65);
    fill('M-7 11 Q0 8 7 11 L5 18 Q1 21 -5 18Z', wash(-7, 13, 13, 1, '#917044', '#c19657', '#745130', '#46372d'));
    fill('M-7 11 Q-2 9 7 11 Q1 14 -7 11', '#30291e');
    if (greens) {
      fill('M-5 11 L-7 6 L-3 8 L-2 4 L1 8 L5 5 L4 10 L8 8 L5 12Z', wash(-3, 5, 4, 7, '#c5ba55', '#5b7133', '#243b31'));
      line('M-4 10 L-6 7 M-2 8 L-1 6 M0 11 L4 7', '#b9b459', 1);
    } else {
      fill('M-6 11 Q-2 5 2 9 L6 11 L5 14 L2 12Z', wash(-6, 10, 12, 3, '#e5cc9a', '#9d8865', '#544836'));
    }
    line('M-7 11 Q-4 13 7 11 M-6 15 Q0 17 5 15 M-4 18 Q1 19 5 18', '#392c24', 1);
    line('M-7 11 Q-4 13 2 12 M-6 14 Q-3 15 1 15 M-5 17 L-1 18', '#e7b465', .7);
    line('M-5 12 L-4 17 M1 12 L1 18 M4 12 L3 18', '#55402a', .7);
    c.restore();
  }

  /** A bent back, white brows and whiskers under a low straw hat. The yoke springs half a step after the feet. */
  function oldMan(t: number, down: boolean) {
    c.save();
    c.scale(-1, 1);
    legs(t, 5.1, down ? -.72 : 0);
    c.restore();
    c.translate(0, -.75 * (1 - Math.cos(2 * t)));
    fill('M-8 -22 Q-2 -29 5 -21 L6 -13 L10 -5 L2 -7 L-6 -6 L-3 -16Z', ink);
    fill('M-8 -22 Q0 -28 5 -20 L4 -15 L8 -6 L1 -10 L-6 -7 L-4 -14Z',
      wash(-6, -21, 12, 1, '#dfcc9d', '#9d9d7d', '#59716b', '#304344'));
    line('M-3 -23 Q3 -21 4 -17 M-3 -14 L-5 -8', '#fce2a9', 1);
    line('M-4 -16 Q-1 -13 5 -16', '#503c2a', 2);
    const spring = Math.sin(2 * t - 1) * 1.5;
    const lean = (down ? 4.8 : 2.2) + Math.sin(t) * 1.85;
    const left = -22 + spring + lean;
    const right = -22 + spring - lean;
    if (down) c.scale(.81, 1);
    basket(-22, left, t - .6, true);
    basket(21, right, t - 1.3, false);
    const bamboo = `M-25 ${left + 1} Q-3 ${-27 - spring} 24 ${right - .3}`;
    line(bamboo, '#4b3021', 2.3);
    line(bamboo, '#d4a359', 1.1);
    fill('M-4 -22 Q-3 -19 -8 -15 L-15 -19 L-13 -22 L-8 -20 L-6 -23Z', '#4c6160');
    line('M-5 -22 L-8 -19 L-13 -21', '#b7b493', 1.1);
    line(`M-13 -20 L-14 ${(left - 25) / 2}`, '#b88352', 2.4);
    fill('M-10 -26 L-9 -30 L-2 -29 L-2 -24 L-7 -21 L-11 -24Z', '#9c603c');
    fill('M-11 -23 L-9 -24 L-7 -23 L-6 -26 L-3 -27 L-6 -18 L-11 -15Z',
      wash(-9, -24, 3, 8, '#edddb6', '#b6b198', '#6d807b'));
    line('M-10 -24 Q-11 -21 -10 -17 M-5 -26 L-6 -22 M-11 -26 l2 -.3', '#fff1cb', .85);
    fill('M-18 -25 Q-14 -31 -7 -36 Q-2 -35 5 -29 Q-3 -24 -18 -25', '#382e27');
    fill('M-18 -26 Q-13 -32 -7 -36 L-4 -36 Q-2 -34 5 -29 L-7 -28Z',
      wash(-14, -32, 15, 6, '#ffdd97', '#d7a556', '#875838', '#423934'));
    line('M-17 -26 Q-13 -32 -6 -36 L-4 -36 M-9 -29 L-7 -33 M-15 -27 L-5 -28', '#fff1b3', .85);
  }

  /** The narrow end is in shade. The bride lifts only the near corner of the long side. */
  function curtain(up: number) {
    fill('M-10 -38 L18 -42 L17 -12 L-9 -9Z', wash(0, -36, 4, 23, '#341f24', '#201923', '#b04e26'));
    // Just a glint on the hairpin and the fingers under the fold.
    spot(12, -21, 9, 9, '#fb9c416e');
    fill('M6 -12 Q5 -26 14 -26 Q18 -23 13 -19 L11 -17 L15 -13Z', '#46242a');
    fill('M11 -21 Q13 -24 16 -21 L15 -17 L12 -16Z', wash(11, -22, 6, 7, '#f9bc74', '#a65944', '#733534'));
    line('M12 -20 l2 -.3', '#482427', .65);
    line('M8 -23 l6 -3 M10 -24 v3', sun, .75);
    const x = 16 - 15 * up, y = -14 - 15 * up;
    const drape = `M-10 -39 L17 -43 Q18 -32 ${x} ${y} Q${x - 1} ${y + 3} -8 -11Z`;
    fill(drape, wash(-10, -25, 27, -3, '#651725', '#c13222', '#b63821', '#962124', '#b63120', '#7e1b25', '#b52920'));
    c.save();
    c.clip(new Path2D(drape));
    for (const fold of [-5, 0, 5, 10, 15]) {
      line(`M${fold} -37 Q${fold + 1} -28 ${fold - up * 9} -13`, '#7c142399', 1.25);
      line(`M${fold + 1} -37 Q${fold + 2} -28 ${fold + 1 - up * 9} -13`, '#ee995959', 1);
    }
    c.translate(3 - up * 3, -24 - up * 2);
    c.rotate(up * .4);
    line('M0 -5 Q7 -1 0 5 Q-7 1 0 -5 M-4 -2 Q2 -3 3 2 Q-2 4 -4 -2', '#f2a545', .8);
    spot(0, -1, 2.4, 2, sun);
    c.restore();
    line(`M-8 -12 Q${x - 2} ${y + 2} ${x} ${y} Q17 -30 16 -39`, gold, 1);
    if (up > .08) {
      line(`M${x + 4} ${y + 3} l-3 -2`, '#f9c487', 2.2);
      line(`M${x - 1} ${y} Q${x + 4} ${y - 1} 14 -37`, '#ffbc60', 1.25);
      line(`M${x} ${y + 1} l1 4`, '#ff8d42', .9);
    }
    line('M-10 -39 L-9 -8 L18 -12 L19 -38', rust, 2.5);
    line('M-10 -39 L-9 -8 L18 -12 M17 -36 L17 -13', gold, 1.05);
    line('M-10 -6 L19 -10', '#54262b', 2);
  }

  /** As they turn up the arch we see more of the rear panel and the ridge of the roof turns with it. */
  function canopy(turn: number) {
    const side = chairSide(turn);
    const x = side.x - 10 * side.across;
    const foot = -9 + side.y - 10 * side.rise;
    const eave = foot - 29;
    const back = -12 - 2 * turn;
    fill(`M-18 -41 L${x + 1} ${eave - 1} V${foot + 2} L-17 ${back + 2}Z`, wash(-18, -29, x + 19, 4, '#bd3823', '#821a1d', '#501b26', '#751925'));
    line(`M-17 -39 L-17 ${back} L${x} ${foot} V${eave} M-15 -37 L-15 ${back - 2} L${x - 2} ${foot - 3}`, '#c88a47', .85);
    line(`M-17 -39 L-17 ${back - 11} M${x} ${foot} l3 -.5`, '#ffd282', 1);
    // The gilt roundel comes into the light for just a few steps.
    c.save();
    c.translate((x - 17) / 2, -24);
    c.scale((x + 17) / 21, 1);
    line('M0 -7 Q11 -3 0 7 Q-11 3 0 -7 M-4 -3 Q1 -2 3 3 Q-3 3 -4 -3', '#bc7439', 1);
    fill('M0 -4 L3 1 L0 3 L-2 -1Z', gold);
    c.restore();
    fill(`M-22 -42 Q-10 -42 -4 -54 L3 -55 Q13 -45 22 -45 L20 -38 L${x} ${eave + 5} L-21 -37Z`, '#651c24');
    fill(`M-22 -43 Q-11 -42 -3 -55 L2 -55 Q12 -44 23 -46 Q19 -44 ${x} ${eave}Z`,
      wash(-17, -51, 36, 8, gold, '#c84026', '#9e2622', '#b82b1b', '#76202a', rust));
    line(`M-22 -43 Q-12 -43 -3 -55 L2 -55 Q12 -44 22 -46 M-2 -54 Q-4 -45 ${x} ${eave} M1 -54 Q4 -44 11 -41`, gold, .95);
    line(`M-22 -42 L${x} ${eave} L22 -45 M-21 -42 Q${(x - 22) / 2} -34 ${x} ${eave} Q${x + 7} -30 20 -43`, '#da7632', 1.45);
    line(`M-21 -43 L${x} ${eave - 1} l6 -1 M8 -42 L20 -45 M-4 -53 L-10 -46`, sun, .95);
    for (const [a, b] of [[-21, -42], [x, eave], [21, -44]]) {
      line(`M${a} ${b} l-1 7`, gold);
      line(`M${a - 1} ${b + 7} l-1 5`, '#ce3c21', 2.4);
      line(`M${a - 2} ${b + 6} l2 -.5`, sun, 1.25);
    }
    fill('M-6 -54 L-3 -57 L-2 -60 L0 -63 L2 -60 L2 -57 L6 -55Z', wash(-4, -60, 9, 3, '#a16526', sun, gold, '#783b20'));
    line('M-4 -55 L3 -56 M-1 -60 l1 -2', sun, 1.05);
  }

  // The postern shares the arch, doors and warm sliver of light of the next gate along this very wall.
  const wall = new Image();
  wall.src = new URL('../../src/ui/art/tiles/7-56-65.avif', import.meta.url).href;
  await wall.decode();
  function gate() {
    c.save();
    c.clip(new Path2D('M-29 -11 L-29 -63 L18 -63 L23 -58 L23 5 L8 4Z'));
    c.drawImage(wall, 193, 611, 68, 129, -30, -64, 54, 73);
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = wash(-29, 0, 52, 0, '#0000', '#000e', '#000', '#000', '#0009');
    c.fillRect(-30, -65, 55, 76);
    c.fillStyle = wash(0, -63, 0, 22, '#0000', '#000', '#000');
    c.fillRect(-30, -65, 55, 76);
    c.restore();
    spot(2, -5, 17, 8, '#ffc57657');
    spot(-8, -2, 24, 8, '#ffd78448');
  }

  function piece(kind: typeof pieces[number]) {
    if (kind === 'gate') gate();
    if (kind === 'shadow') spot(4, 0, 30, 8, '#142337b3');
    if (kind === 'pole') {
      line('M-37 0 Q0 1.8 37 0', '#3f2525', 2.3);
      line('M-36 -.6 Q0 1 36 -.6', '#935030', .98);
      line('M-36 -1 L-32 -.9 M-18 0 L-9 0 M24 -.4 L36 -1', '#d09452');
      for (const side of [-1, 1]) {
        line(`M${side * 35} -1 v2`, gold, 2);
        line(`M${side * 33} 0 l-1 5`, silk, 1.5);
      }
    }
  }

  for (const [index, row] of rows.entries()) {
    for (let i = 0; i < steps; i++) {
      c.save();
      c.translate((i + .5) * cell, index * cell + foot);
      const t = TURN * i / steps;
      const progress = i / (steps - 1);
      if (row === 'silk') curtain(progress);
      else if (row === 'canopy') canopy(progress);
      else if (row === 'elder' || row === 'descent') oldMan(t, row === 'descent');
      else if (row === 'bow') man(0, row, clamp(progress / gathered), clamp((progress - gathered) / (1 - gathered)));
      else if (row === 'gather' || row === 'stoop') man(0, row, progress);
      else man(t, row);
      c.restore();
    }
  }
  for (const [i, kind] of pieces.entries()) {
    c.save();
    c.translate((i + .5) * cell, rows.length * cell + foot);
    piece(kind);
    c.restore();
  }
  // The eaves, posts and stone lip of the near parapet, in the same tracing as the path of the feet.
  c.translate(mask.column * cell - mask.x, rows.length * cell - mask.y);
  fill('M136 32 H247 V201 L231 229 L253 235 L238 247 L218 251 L190 256 V300 H136Z', ink);
  fill('M208 249 L213 248 V287 H208Z M217 249 H222 V284 H217Z M237 243 H242 V279 H237Z', ink);
  fill('M136 281 L211 298 L219 299 L219 304 L247 310 L271 319 L290 324 L324 325 L370 304 L412 278 L415 265 L416 238 L421 234 L423 225 L431 227 L431 221 Q461 204 485 199 L486 187 L490 185 L495 182 L502 185 V198 L541 187 L570 173 L615 158 V351 H136Z', ink);
  fill('M244 314 L245 308 L250 309 L250 316Z M264 321 L264 312 L269 313 V322Z M287 327 L287 305 L293 300 L299 305 V330Z M310 326 L309 315 L320 311 L323 326Z', ink);
  line('M214 302 L291 323', ink, 2.2);
  fill('M534 32 H615 V173 L592 160 L575 140 L575 98 L562 84 L545 85 L539 94Z', ink);
  await give(new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer()));
}
