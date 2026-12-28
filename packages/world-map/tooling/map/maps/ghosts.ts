import { GHOST_SHEET, smooth, TURN } from '@daoyuan/world-map/ui/tooling';
import { give } from '../../kit/gpu';

/** Draw all poses at four times their size, down to the loose threads of the sleeves. */
export async function draw() {
  const { cell, steps, foot, rows } = GHOST_SHEET;
  const scale = 4;
  const canvas = new OffscreenCanvas(cell * steps * scale, cell * rows.length * scale);
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.scale(scale, scale);
  c.lineCap = 'round';
  type Paint = CanvasGradient | string;
  function wash(x: number, y: number, toX: number, toY: number, ...colours: string[]) {
    const paint = c.createLinearGradient(x, y, toX, toY);
    colours.forEach((colour, index) => paint.addColorStop(index / (colours.length - 1), colour));
    return paint;
  }
  function fill(d: string, paint: Paint) {
    c.fillStyle = paint;
    c.fill(new Path2D(d));
  }
  function line(d: string, paint: Paint, width = 1) {
    c.strokeStyle = paint;
    c.lineWidth = width;
    c.stroke(new Path2D(d));
  }
  function light(x: number, y: number, wide: number, high: number, colour: string) {
    c.save();
    c.translate(x, y);
    c.scale(wide, high);
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, colour);
    glow.addColorStop(1, colour.slice(0, 7) + '00');
    c.fillStyle = glow;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  const [ice, pearl, shade, ink] = ['#d8efe3', '#fffce8', '#53666a', '#192731'];
  const wave = (t: number) => Math.sin(t * TURN);
  // The crossing lapels turn with the chest. The wide sleeves lag behind each wrist.
  function sleeve(side: number, arm: number, lift: number, wind: number, near: boolean) {
    c.save();
    c.translate(side * 6, -15);
    const x = arm - side * 6;
    const y = 15 - lift;
    const end = x * .8 + wind * 15;
    const low = y + 18 + wind * 2;
    const edge = wash(x, y - 3, end, low + 2, pearl, '#c9eee2ba', '#d3e9e13d');
    const lining = wash(0, -3, 0, low, near ? '#d5e5de' : '#abbdb9', '#557575c0', '#94b9b56c');
    fill(`M-4 3 Q-2 -6 4 -2 Q${x * .4 + 9} ${y + 1} ${x + 5} ${y - 4}
      C${x + 3} ${y + 4} ${end + 12} ${low - 6} ${end + 7} ${low}
      Q${end - 12} ${low - 5} -4 3`, lining);
    const tip = wind < 0 ? 1 : -1;
    fill(`M${x} ${y - 5} q${tip * 5} 0 ${tip * 8} -3 q${tip * 2} 5 ${-tip * 7} 6Z`, ice);
    line(`M1 0 Q${x * .5 + 8} ${y + 4} ${end + 7} ${low - 1} Q${end - 7} ${low - 7} ${x} ${y - 3}`, edge, 2);
    fill(`M-2 -2 Q${x * .6} ${y - 1} ${x - 4} ${y - 5} Q${x - 7} ${y + 9} ${end} ${low}
      Q${x - 4} ${y + 10} ${x - 2} ${y - 2} Q${x * .6} ${y + 3} -2 -2`, edge);
    line(`M2 1 Q${x} ${y + 2} ${end} ${low - 6}`, '#314653ae', 2.3);
    line(`M3 -1 Q${x * .4 + 12} ${y + 4} ${end + 10} ${low - 4} M${x - 5} ${y - 2} Q${x - 6} ${y + 11} ${end} ${low - 2}`, ice, .8);
    c.restore();
  }

  /** Overlapping washes and long, broken highlights. The two sides of the hem take separate strides. */
  function skirts(t: number, wind: number, stride: number) {
    const hem = wash(0, -4, 0, 46, '#b2c4b8ec', '#6f989792', '#aecfc15d', '#baffe600');
    for (const side of [-1, 1]) {
      const sway = wave(t + side * .15);
      const x = side * (5 + stride) + wind * 14 + 4 * sway;
      const y = 40 - 6 * Math.abs(wind) - side * 4 * wave(t + .25);
      const drift = x + 10 * wind + 5 * sway;
      fill(`M-7 -5 Q${x - 17} 15 ${x - 8} ${y - 4} Q${x + 1} ${y + 8} ${drift} ${y}
        C${x - 13} ${y - 3} ${x + 15} 16 8 -5Z`, hem);
      for (let i = 0; i < 4; i++) {
        const edge = x - 7 + i * 4;
        const fold = edge - wind * 13 + 6 * wave(t + i * .3);
        const end = y - 7 + i;
        fill(`M${side * 5} -3 C${side * 7 + i} 9 ${fold} 19 ${edge} ${end}
          Q${edge + wind * 4} ${y + 5} ${drift + side * i} ${y + i}
          Q${edge + wind * 9} ${y + 3} ${edge + 1} ${end - 2} C${fold + 7} 19 ${side * 9} 9 ${side * 5} -3`,
        wash(0, 0, 0, y + 5, '#e0eee8cc', '#d3f4ecc0', '#cdf6e718'));
      }
      line(`M${side * 7} 6 C${side * 6} 23 ${x + 16 * side} 21 ${x} ${y}`, '#dbffeeba', 1.2);
      line(`M${side * 3} 12 Q${x - 9} 20 ${x} ${y - 5} Q${drift} 45 ${drift + 6} 38`, '#ecfff5a3', .8);
    }
  }

  function coat(turn: number) {
    fill('M-5 -21 Q-11 -18 -10 -10 L-7 0 Q-9 13 -15 16 Q-5 15 2 11 L9 16 L7 0 Q16 -21 4 -21Z',
      wash(-11, -10, 11, 1, ice, '#92a5a1', '#374e57', '#95beb6cc'));
    const fold = turn * 5;
    fill(`M-7 -19 L4 -19 L${fold} -6 L${fold - 3} 4 L-6 -4Z`, shade);
    line(`M-6 -18 L${fold} -6 L6 -19 M${fold} -6 L${fold - 3} 5 L-9 14`, '#ebffeadc', 1.8);
    line('M-7 -2 Q-2 0 7 -3', ink, 3);
    line('M-6 -2 Q1 0 7 -3', '#a0c7ba', 1);
  }

  /** A pale face in the shadow of a cowl, a veil or a folded paper cap. The eyes turn before the shoulders. */
  function head(kind: string, turn: number, lean: number, surprise: number, wind: number) {
    c.save();
    c.translate(turn * 2, -30);
    c.rotate(lean);
    const face = turn * 5.2;
    const red = kind === 'scarf';
    const crown = kind === 'hat';
    const loose = kind === 'veil';
    if (!red) c.scale(crown ? .85 : .95, .94);
    const hair = wash(-13, -8, 12, 10, '#dae6dc', '#586f79', '#23333f', '#7ca0a8');
    light(0, 0, 28, 26, '#deffef66');
    fill('M-12 2 Q-15 -12 -3 -14 C12 -17 16 -6 13 4 Q13 12 17 18 Q-3 7 -14 16Z', hair);
    c.save();
    c.translate(face, 0);
    c.scale(1 - .19 * Math.abs(turn), 1);
    fill('M-10 -5 C-9 -14 10 -14 10 -4 Q12 4 4 10 Q0 14 -5 10 Q-13 2 -10 -5Z',
      wash(-5, -9, 5, 9, '#73898e', '#ffffe7', '#daead8', '#799592'));
    line('M-9 -6 Q-13 5 -2 11', pearl, 1.2);
    for (const side of [-1, 1]) {
      const x = side * 4.9 + turn * 2;
      c.save();
      c.translate(x, 2 - surprise * 1.2);
      c.scale(side * (1 - side * turn * .32), (red ? 1 : .72) + .18 * surprise);
      light(0, 0, 6, 6, '#314e58c8');
      fill(`M-2.5 0 Q-.7 ${-3 - 3 * surprise} 2 -1.6 Q4 1 0 ${3.1 + 1.6 * surprise} Q-2 4 -2.5 0`, ink);
      fill('M1 1 Q0 3 2 8 L-1 3Z', '#1a343b70');
      line(`M-2 ${-3.5 - surprise * 2} Q-.3 ${-3 - surprise * 2} 2 -2.5`, shade, .8);
      c.restore();
    }
    fill(`M-1.4 7 q1 -2 2.7 -.3 q-1 ${1.5 + 5 * surprise} -2.7 .3`, '#41616b');
    c.restore();
    const high = crown ? -19 : red ? -17 : -16;
    if (red) {
      fill('M-6 -11 Q-11 -22 1 -21 Q8 -22 5 -12Z', hair);
      line('M-6 -17 Q-5 -22 2 -20 M-7 -14 L6 -15', ice, 1.4);
      line('M-7 -14 L6 -15 M-2 -15 L-9 -11', '#ff8256', 1.7);
    }
    const back = 14 + 10 * wind;
    fill(`M${face - 11} 5 Q-18 -10 -4 ${high} Q9 -15 13 -5 C15 8 ${back} 15 ${back + 3} 24
      Q${face + 9} 12 ${face + 8} -2 L${face - 2} -9 Q${face - 11} -5 ${face - 11} 5`,
    loose || red ? hair : wash(-10, high, 4, 25, pearl, '#bbd4c6', '#61777b', '#cdf8ee30'));
    line(`M-13 -3 Q-10 ${high} 0 ${high + 1} Q12 -12 13 -2 Q13 10 ${back + 6} 21`, '#edfff2e0', 1.1);
    line(`M${face - 9} -5 L${face - 2} -9 Q${face + 7} -6 ${face + 9} 1 L${face + 14} 14`, loose ? '#b5e5d7' : pearl, 1.3);
    // A broken silver edge. Loose hair falls past the shoulder and the hood streams away from it.
    fill(`M-14 2 Q-17 -12 -4 ${high} L1 -14 Q-12 -11 -14 2 M1 -14 Q10 -14 13 -4 L6 -10Z`, pearl);
    const end = loose ? 39 : 22;
    for (let i = 0; i < 4; i++) {
      const x = 8 + i * 2;
      const out = back + i * 2 - 5;
      const y = end + 3 * wave(i * .3 + wind);
      fill(`M${x - 6} -12 C${x + 7} -7 ${x - 2} ${y - 3} ${out + 6} ${y}
        C${x - 2} ${y + 3} ${x + 3} -4 ${x - 6} -12`,
      wash(0, -12, 0, y, '#e2f9efbc', i % 2 === 0 ? '#c7ebdbaf' : '#5775799e', '#efffe600'));
    }
    if (crown) {
      fill('M-13 -6 L-10 -21 L4 -23 L10 -10 L3 -6Z', wash(-10, -10, 10, -14, pearl, '#88a199', shade));
      fill('M-11 -10 L-10 -22 L4 -23 L0 -21 L4 -14 L-6 -18 L-2 -12Z', '#f5ecdcd1');
      line('M-13 -7 L-10 -21 L6 -23 M-5 -20 L-5 -13', ice, 1.45);
      line('M-14 -9 L9 -13 Q7 3 20 9', ink, 2);
      line('M-12 -7 L-5 -8 M3 -9 L9 -10 Q9 -3 14 -1', pearl, .9);
      line('M-5 10 L-4 20 L0 11', '#efffedef', 1.9);
    }
    if (loose) {
      line(`M-15 7 Q-17 -13 -3 -15 L6 -14 Q12 -12 15 4 Q18 20 ${back + 9} 23`, ice, 2.1);
      line(`M-7 -12 Q-23 3 -12 23 Q-13 16 -11 6 M9 -5 Q12 12 ${back - 1} 21`, '#acd8ceaf', 1.3);
      fill('M-9 -14 C-13 -22 -7 -23 -3 -16 Q-5 -23 0 -22 Q4 -21 1 -16 Q8 -24 10 -18 L3 -13Z', '#fffbe4da');
      line('M-8 -15 Q-19 -25 -2 -18 M5 -16 C14 -25 15 -15 6 -15 M-2 -15 Q-22 -17 -14 12', pearl, .8);
    }
    c.restore();
  }

  function scarf(wind: number, lift: number, t: number) {
    const end = wind * 43;
    const high = 6 * wave(t - .25) + 16 - 13 * lift;
    light(0, -17, 17, 9, '#ffae687a');
    const silk = wash(0, -18, end, -17 + high, '#ff8956', '#ad3423', '#e65f3b', '#ed9d6290');
    fill('M-10 -23 Q-3 -15 11 -21 L10 -15 Q-2 -10 -9 -18Z', '#bd3922');
    line('M-9 -22 Q-5 -17 1 -17 L10 -20', '#ffa168', 1.8);
    fill(`M0 -16 C${end * .42} -24 ${end * .52} ${high - 10} ${end} ${high - 20}
      Q${end * .67} ${high - 5} ${end * .5} ${high - 11} Q${end * .28} -16 4 -13Z`, silk);
    line(`M0 -17 C${end * .47} -23 ${end * .43} ${high - 10} ${end} ${high - 20}`, '#ffb776', .95);
    line(`M0 -16 Q${end * .22} -7 ${end * .58} ${high - 5} Q${end * .94} ${high} ${end * .9} ${high - 9}`, silk, 2.1);
  }

  function figure(row: typeof rows[number], t: number) {
    const aside = row.endsWith('Aside') ? t : 0;
    const kind = row.startsWith('hat') ? 'hat' : row.startsWith('hood') ? 'hood' : row.startsWith('veil') ? 'veil' : 'scarf';
    const start = row === 'startle' ? t : 0;
    const stop = row === 'stop' ? 1 - t : 0;
    const run = Number(row === 'run');
    const hurry = run + smooth((start - .52) / .48) + smooth((stop - .5) / .5);
    const surprise = run + Math.min(1, start * 1.55) + stop;
    const turn = -.78 + 1.41 * (run + Math.min(1, start * 1.6) + Math.min(1, stop * 1.5)) + 1.1 * aside;
    const sway = wave(t);
    const check = wave(start * .5);
    const tilt = (kind === 'hood' ? -.23 : -.08) + .56 * hurry + .28 * aside - .32 * wave(stop * .5) - .16 * check;
    const wind = .42 + .14 * sway - 1.28 * hurry - .39 * aside;
    const stride = sway * (4 + 10 * hurry);
    const reach = -8 + 5 * aside + 8 * surprise;
    // After braking, gather up the scarf, then tuck the hand away.
    const tidy = wave(.5 * smooth(stop / .54));
    const lift = 12 * aside + 22 * surprise - 11 * hurry + (kind === 'hat' ? 5 : 0);
    const pump = (3 + 20 * hurry) * sway;
    light(0, 0, 32, 44, '#c2eddb6e');
    skirts(t, wind, stride);
    c.save();
    c.rotate(tilt);
    sleeve(-1, reach + pump - 10 * surprise - 7 * check, lift + pump * .34, wind, false);
    coat(turn);
    head(kind, turn, -.04 + .23 * aside + .18 * surprise - .4 * hurry + sway * .07 + .21 * tidy, surprise, wind);
    if (kind === 'scarf') scarf(.69 - 1.63 * hurry, hurry, t);
    sleeve(1, reach - pump + 12 * surprise + 6 * check - 5 * tidy, lift - pump * .34 + 9 * tidy, wind, true);
    c.restore();
  }
  for (const [i, row] of rows.entries()) {
    const cycle = ['hood', 'veil', 'hat', 'scarf', 'run'].includes(row);
    for (let j = 0; j < steps; j++) {
      c.save();
      c.translate(j * cell + cell / 2, i * cell + foot - 44);
      figure(row, j / (cycle ? steps : steps - 1));
      c.restore();
    }
  }
  // At the density of the finest tiles each figure and its margin are about 80 pixels high.
  const sheet = new OffscreenCanvas(80 * steps, 80 * rows.length);
  const out = sheet.getContext('2d')!;
  out.imageSmoothingQuality = 'high';
  out.drawImage(canvas, 0, 0, sheet.width, sheet.height);
  const png = await sheet.convertToBlob();
  await give(new Uint8Array(await png.arrayBuffer()));
}
