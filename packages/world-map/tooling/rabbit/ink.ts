/** Each drawing is registered on the same three rail posts. Positive y runs down the page. */
import { chance, clamp, mix, RABBIT_SHEET, smooth, TURN } from '@daoyuan/world-map/ui/tooling';
import { give } from '../kit/gpu';
import { across, brush, cell, dab, fill, glow, line } from './brush';
import { arm, body, head, paw } from './fur';
import { blossom, hollow, mortar, pestle } from './jade';

const { side, pixels, grid: [columns, rows], bowl, raised, hidden, blink, reach, upturned, stone, peek, flower } = RABBIT_SHEET;

/** Three snow caps and the ridge of the balustrade come in front of the feet, the pestle and the bowl alike. */
function rail() {
  brush.save();
  brush.globalCompositeOperation = 'destination-out';
  fill('#000', 'M0 135 L39 136 41 132 44 131 47 135 69 136 74 133 75 126 81 122 85 125 89 135 121 135 123 130 129 126 133 135 160 135V160H0Z');
  // Cool reflected light at the feet, soft in the rising mist.
  brush.globalCompositeOperation = 'source-atop';
  fill(across(0, 24, 0, 136, '#aecbf21c', '#afccf524', '#a4c7e835', '#acccfa62'), 'M0 0H160V160H0Z');
  brush.restore();
  // Follow the old rail. Break the line where the snow lies thinly over the stone.
  line('#5677a4b0', 2.6, 'M17 137 L51 138 72 137 M88 138 L121 136 M132 137 L143 138');
  line('#eff7ffb8', 2.3, 'M12 135 L31 134 44 135 69 135 M83 135 L107 134 124 135 M129 135 L140 134');
  for (const [x, y, size] of [[43, 131, .53], [81, 122, 1], [128, 126, .84]]) {
    brush.save();
    brush.translate(x, y);
    brush.scale(size, size);
    fill(across(-6, 6, 7, 10, '#98bfe3ad', '#edf5ffe3', '#77a1cdcf', '#4d71a4bf'), 'M-6 14 L-5 9 -8 7 -5 5 0 0 4 3 7 9 4 10 6 18Z');
    line('#f7feffdb', 1.8, 'M-6 6 L-2 2 1 1 M-4 9 L2 8');
    brush.restore();
  }
}

/** A little of the ground medicine leaps over the near rim at the blow. */
function powder(age: number) {
  if (age >= 1) return;
  glow('#fff1c89c', ...bowl, 27 * (1 - age), 13);
  for (let i = 0; i < 12; i++) {
    const speed = chance(i, 19);
    const away = (chance(i, 3) - .5) * (44 + 34 * age);
    const y = bowl[1] - 2 - age * (1.34 - age) * (16 + 35 * speed);
    const size = (.7 + 1.3 * speed) * (1 - age);
    dab(i % 2 ? '#fff8c8' : '#ffffff', bowl[0] + away, y, size, size * 1.7, away / 19);
  }
}

/** A little white tail gives the stone away. Tilt the lip just far enough to see one eye. */
function rock(look: number) {
  dab(across(131, 116, 134, 135, '#fffdf9', '#dfeafa', '#90adce'), 131, 124, 10, 9, .34);
  dab('#395574', 100, 130, 29, 5);
  if (look > 0) head(99, 136 - look * 11, -.14, .12, 1 - look, -3, 3);
  paw(110, 134 - look * 2, .12);
  brush.save();
  brush.translate(100 + look * 1.6, 132 - look * 7);
  brush.rotate(Math.PI + look * .27);
  mortar(true);
  brush.restore();
}

function paint(frame: number) {
  glow('#385380ce', 99, 134, 45, 11);
  if (frame >= stone) {
    rock((frame - stone) / (peek - stone));
    return;
  }
  const lift = clamp(frame / raised);
  const hide = clamp((frame - raised) / (hidden - raised));
  const shut = clamp((frame - hidden) / (blink - hidden));
  const lean = clamp((frame - blink) / (reach - blink));
  const toss = clamp((frame - reach) / (upturned - reach));
  const tuck = clamp((frame - upturned) / (stone - upturned));
  const pull = smooth((hide - .04) / .9);
  const stretch = Math.sin(toss * Math.PI);
  const turn = .18 + .82 * smooth((hide - .28) * 1.68) - .65 * lean + .65 * smooth(toss * 1.5);
  const bend = lean * (1 - smooth(toss * 1.7));
  const duck = smooth((toss - .4) / .6);
  const jump = Math.sin(hide * Math.PI);
  const x = 84 + 5 * lift + 11 * pull - 22 * bend;
  const y = 76 - 9 * lift - 2 * pull - 3 * jump + 20 * bend + 18 * duck + 45 * tuck;
  const at = mix(x + 12, x + 1, turn);
  const shoulder = y + 23 - 16 * tuck;
  const eyes = Math.max(smooth(1 - frame / 2.3), shut * (1 - lean), smooth((toss - .68) * 4));
  const left = .47 - .35 * lift - .42 * pull - .37 * shut + .74 * bend - 2.25 * duck;
  const right = .98 - .43 * lift - .18 * pull + .42 * jump + .72 * bend + 2.32 * duck;
  const nod = -.36 + .22 * lift + .18 * pull - .14 * jump - .37 * bend + .2 * stretch;

  // The heavy end stays on the centreline of the mortar. The handle swings round the shoulder, tip last.
  const sweep = smooth((hide - .17) / .79);
  const stick = .12 + .95 * Math.sin(sweep * Math.PI) + .41 * sweep;
  const shaft = 47 + 68 * sweep - 15 * duck;
  const grip = 86 - 33 * lift + 55 * sweep + 22 * Math.sin(sweep * Math.PI) + 18 * duck;

  // The hands release the bowl for half a turn. Its foot comes down uppermost.
  const bowlX = mix(bowl[0], 100, smooth(toss));
  const bowlY = bowl[1] - 40 * duck - 54 * stretch + 64 * tuck;
  const angle = Math.PI * toss;
  const catchAt = smooth((toss - .56) / .44);
  const paws = smooth(lean * 1.5);
  const nearX = mix(shaft - 13 * Math.sin(stick) + 3 + 19 * sweep, 67 + 57 * toss - 11 * tuck, paws);
  const nearY = mix(grip + 14 * Math.cos(stick) - 13 * sweep, 112 - 45 * stretch - 37 * catchAt + 60 * tuck, paws);
  const farX = mix(shaft + 9 * Math.sin(stick) - 3, 24 + 53 * toss + 10 * tuck, paws);
  const farY = mix(grip - 9 * Math.cos(stick), 110 - 49 * stretch - 35 * catchAt + 55 * tuck, paws);

  if (toss < 1) glow('#274474ad', bowl[0], 135, 37 * (1 - toss), 9);
  const holding = () => {
    brush.save();
    brush.translate(shaft, grip);
    brush.rotate(stick);
    pestle();
    brush.restore();
  };
  const behind = sweep > .56;
  if (behind && tuck < .7) holding();
  if (tuck < .86) arm(at - 13, shoulder, farX, farY, false);
  body(at, shoulder, turn, tuck);
  head(x, y, nod, turn, eyes, left, right);
  if (sweep < .42) {
    brush.save();
    brush.translate(bowlX, bowlY);
    hollow();
    brush.restore();
  }
  if (!behind) holding();
  if (sweep < .42) paw(farX, farY, -.36);
  if (tuck < .86) arm(at - 5 + 14 * sweep, shoulder + 5, nearX, nearY, true);
  if (sweep < .42) paw(nearX, nearY, -.18);
  brush.save();
  brush.translate(bowlX, bowlY);
  brush.rotate(angle);
  if (sweep >= .42 && toss < .61) hollow();
  mortar(toss >= .61);
  brush.restore();
  if (sweep >= .42 && tuck < .83) {
    if (lean > .26) paw(farX, farY, -.56);
    paw(nearX, nearY, .14);
  }
  powder(frame / 4);
}

export async function draw() {
  const sheet = new OffscreenCanvas(pixels * columns, pixels * rows);
  const page = sheet.getContext('2d')!;
  page.imageSmoothingQuality = 'high';
  page.filter = 'blur(.66px)';
  for (let i = 0; i < rows * columns; i++) {
    brush.clearRect(0, 0, side, side);
    if (i < flower) {
      paint(i);
      rail();
    } else blossom((i - flower) * TURN / columns);
    page.drawImage(cell, (i % columns) * pixels, Math.floor(i / columns) * pixels, pixels, pixels);
  }
  await give(new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer()));
}
