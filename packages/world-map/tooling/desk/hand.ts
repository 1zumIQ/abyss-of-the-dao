/** The painted left hand, seen from above the back of the knuckles. */
import path from 'node:path';
import type { Point } from '@daoyuan/world-map/atlas';
import { chance, handStroke, mix, smooth, WONDERS, wristAt } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';
import { MADE } from '../kit/browser';

const { hand } = WONDERS.desk;
const { width, height, columns, rows, origin: [ox, oy], contour } = hand;
const raw = { width, height, channels: 4 } as const;

// The pads still trail on the silk as the wrist comes up, then reach over the rod. Last of all the index bends.
const lifted: readonly Point[] = [
  [0, -40], [43, -56], [93, -70], [123, -70],
  [163, -87], [194, -86], [213, -72], [212, -63], [199, -64], [177, -68], [145, -47],
  [186, -60], [221, -48], [247, -28], [251, -16], [240, -13], [213, -26], [182, -32], [156, -21],
  [205, -25], [250, 1], [272, 30], [268, 40], [257, 35], [235, 18], [198, 0], [160, 6],
  [202, 4], [231, 28], [249, 60], [243, 73], [231, 67], [213, 48], [191, 31], [147, 33],
  [120, 37], [133, 61], [153, 80], [163, 110], [161, 122], [148, 119], [137, 103],
  [107, 82], [77, 68], [50, 49], [25, 41], [0, 42],
];
const reach: readonly Point[] = [
  [0, -40], [45, -53], [94, -60], [123, -56],
  [175, -62], [217, -52], [235, -41], [236, -31], [221, -31], [184, -38], [142, -35],
  [194, -40], [246, -20], [274, -2], [274, 6], [265, 10], [244, 3], [205, -10], [160, -9],
  [220, -8], [281, 18], [305, 44], [303, 55], [291, 54], [266, 36], [212, 20], [166, 19],
  [215, 28], [261, 54], [283, 88], [277, 98], [264, 92], [243, 71], [207, 55], [157, 50],
  [129, 53], [149, 79], [176, 101], [189, 129], [188, 142], [176, 140], [163, 125],
  [127, 103], [91, 82], [62, 62], [35, 50], [0, 42],
];
const grip: readonly Point[] = [
  [0, -42], [42, -55], [95, -59], [123, -55],
  [177, -78], [214, -71], [235, -51], [233, -40], [219, -42], [190, -53], [152, -34],
  [205, -44], [242, -36], [263, -12], [266, 5], [255, 3], [234, -12], [205, -17], [164, -6],
  [219, -6], [265, 13], [280, 42], [279, 56], [266, 54], [246, 34], [213, 19], [164, 23],
  [211, 30], [251, 56], [272, 84], [267, 99], [255, 91], [237, 75], [205, 58], [161, 55],
  [137, 56], [158, 72], [202, 88], [225, 106], [229, 119], [214, 126], [187, 119],
  [139, 106], [97, 88], [64, 64], [33, 51], [0, 44],
];
const between = (a: Point, b: Point, t = .5): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const curve = (points: readonly Point[]) => 'M' + handStroke(points).filter((_, i) => i % 3 === 0)
  .map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

function fingers(p: readonly Point[]) {
  return [[3, 6, 10], [10, 14, 18], [18, 22, 26], [26, 30, 34], [35, 39, 43]].map(([a, b, c], i) => {
    const base = between(p[a], p[c]);
    const joint = between(p[a + 1], p[c - 1]);
    const end = between(p[b - 2], p[b + 2]);
    const tip = p[b];
    const [x, y] = between(tip, end, .46);
    const slope = Math.atan2(tip[1] - end[1], tip[0] - end[0]) * 180 / Math.PI;
    const origin: Point = [37, i * 14 - 31];
    const nail = i === 4 ? .97 : i === 0 ? .67 : .76;
    // Pool the cool wash below each joint. A broken line of white follows the tendons back to the cuff.
    return `<g filter="url(#soft)" fill="none" stroke-linecap="round">
      <path d="${curve([origin, base, joint, end, tip])}" stroke="#ffffeb" stroke-width="13" opacity=".64" transform="translate(0 -3)"/>
      <path d="${curve(p.slice(b + 1, c + 1))}L${between(base, origin, .34).join(' ')}" stroke="#694d56" stroke-width="9" opacity=".46"/>
    </g>
    <path d="M${base.join(' ')}Q${joint[0]} ${joint[1] - 8} ${end.join(' ')}" stroke="#ffefd2" stroke-width="1.7" fill="none" opacity=".6"/>
    <path d="M${p[c].join(' ')}q-9 -1 -18 4" fill="none" stroke="#775764" stroke-width="1.2" opacity=".7"/>
    <g transform="translate(${joint.join(' ')}) rotate(${slope * .47})" stroke="#a57769" opacity=".61" fill="none">
      <path d="M-4 -10Q4 -9 5 -4 M-3 -6L2 -3 M2 7Q5 6 5 3" stroke-width="1.1"/>
    </g>
    <g transform="translate(${x} ${y}) rotate(${slope}) scale(${nail})">
      <path fill="#e8b394" stroke="#ae776c" stroke-width=".9" d="M-12 0Q-11 -11 9 -7L15 -2L11 5Q-11 10 -12 0"/>
      <path fill="#fff8dc" d="M-10 -3Q-5 -8 9 -6L14 -2L11 4L8 -2Q0 -6 -10 -3"/>
      <path fill="none" stroke="#b88270" stroke-width="1.1" d="M-21 -6Q-16 -4 -18 1M-25 -4L-22 -1"/>
    </g>`;
  }).join('');
}

/** The lower hem stays in the paper while the gathered silk unfolds sideways. */
function cloth(index: number) {
  const { palm, well } = wristAt(index);
  const x = well[0] - palm[0];
  const y = Math.max(62, well[1] - palm[1]);
  const high = Math.min(-31, -14 + x * .22);
  return `
 <path fill="url(#cuff)" stroke="#27334b" stroke-width="2" d="M${x - 70} ${y + 21} Q${x - 53} ${high} -24 -72L20 43C-24 99 ${x + 61} ${y - 37} ${x + 60} ${y + 16}Z"/>
 <path fill="#97b1b2" d="M${x - 64} ${y + 8}Q${x - 48} ${high + 6} -33 -70Q${x * .86} -24 ${x - 29} ${y - 23}Q${x * .85} 19 -36 -34Q${x + 25} 51 ${x - 41} ${y}Z"/>
 <path fill="#e9e7cd" d="M${x - 52} ${y - 39}Q${x - 26} ${high} -27 -70Q${x - 13} ${high + 5} ${x - 52} ${y - 39} M-34 -50Q${x} -10 ${x - 11} ${y}Q${x * .87} 0 -34 -50Z"/>
 <path fill="#202e49" d="M${x - 37} ${y + 12}Q${x - 31} 42 -43 1Q${x * .89} 54 ${x - 3} ${y - 25}L-16 28Q${x * .71} 94 ${x + 15} ${y + 13}Z"/>
 <path fill="none" stroke="#c4a576" stroke-width="2.4" d="M-38 -58 Q${x - 20} ${high + 15} ${x - 57} ${y}M-29 33 Q${x + 2} 107 ${x + 35} ${y + 5}"/>
 <path fill="none" stroke="#dcd8bd" stroke-width="3.3" opacity=".61" d="M-31 -67Q${x - 12} ${high + 13} ${x - 44} ${y - 33}M-32 -48Q${x} 0 ${x - 27} ${y - 16}"/>
 <path fill="none" stroke="#282d4e" stroke-width="1.8" opacity=".61" d="M-31 -42Q${x * .82} -20 ${x - 24} ${y - 11}M-32 -8Q${x * .76} 17 ${x - 15} ${y}"/>
 <path fill="none" stroke="#ead196" stroke-width="2.8" stroke-dasharray="2 9" d="M-31 -54Q${x - 13} ${high + 20} ${x - 53} ${y}"/>
 <path fill="#2a4551" stroke="#182b40" stroke-width="2" d="M-29 -72Q-58 -29 -35 47L-18 76Q7 70 32 54Q-3 2 23 -51Q6 -81 -29 -72Z"/>
 <path fill="none" stroke="#b99055" stroke-width="3.5" d="M-25 -70Q-51 -14 -15 72M13 -60Q-11 -7 21 59"/>
 <path fill="none" stroke="#e1c38b" stroke-width="1.65" d="M-18 -65Q-41 -15 -8 68M-21 -23Q-25 -38 -9 -48Q-1 -36 -21 -23Q-36 -7 -12 6T-4 43Q-2 26 -16 32Q-16 46 -2 51 M-13 -19L-8 -10L-13 -4L-18 -10Z"/>
 <path fill="#f0c672" d="M-20 11L-12 14L-8 26L-17 21Z M-5 56L3 45L3 59L-2 64Z"/>
 <path d="M20 -53Q-8 0 31 56" fill="none" stroke="#ede2be" stroke-width="7"/>
 <path d="M23 -50Q-4 1 33 53" fill="none" stroke="#716267" stroke-width="1.4"/>`;
}

async function pose(index: number) {
  const up = (index - hand.flat) / (hand.lifted - hand.flat);
  const out = (index - hand.lifted) / (hand.reach - hand.lifted);
  const hold = (index - hand.reach) / (hand.grip - hand.reach);
  const free = (index - hand.slip) / (hand.release - hand.slip);
  const points = contour.map((p, i) => {
    const order = Math.min(1, i / 34);
    const rise = smooth((up - .2 * order) / .8);
    const over = between(between(p, lifted[i], rise), reach[i], smooth(out));
    const curl = smooth((hold - .17 * order) / .83);
    const [u, v] = between(between(over, grip[i], curl), lifted[i], smooth(free));
    const bend = smooth((free - .1 * order) / .77);
    return [u * (1 - .46 * bend), v - 32 * bend * order] as const;
  });
  const shape = curve(points) + 'Z';
  const sleeve = smooth(up * 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * width}" height="${2 * height}" viewBox="${-ox} ${-oy} ${width} ${height}">
    <defs>
      <filter id="soft" x="-20%" y="-60%" width="140%" height="220%" color-interpolation-filters="sRGB">
        <feGaussianBlur stdDeviation="3.8"/>
      </filter>
      <linearGradient id="skin" x1=".09" y1="0" x2=".16" y2="1">
        <stop stop-color="#fff4d7"/><stop offset=".28" stop-color="#fbdeb5"/><stop offset=".54" stop-color="#ead1b8"/>
        <stop offset=".81" stop-color="#b78e81"/><stop offset="1" stop-color="#746478"/>
      </linearGradient>
      <linearGradient id="cuff" x1="0" y1="0" x2=".6" y2="1">
        <stop stop-color="#e2e8d7"/><stop offset=".36" stop-color="#72899a"/><stop offset=".56" stop-color="#394d69"/>
        <stop offset=".71" stop-color="#8ca0a9"/><stop offset="1" stop-color="#1e2e49"/>
      </linearGradient>
      <clipPath id="back"><path d="${shape}"/></clipPath>
    </defs>
    <path d="${shape}" fill="url(#skin)" stroke="#222136" stroke-width="2.4"/>
    <g clip-path="url(#back)">
      <path d="M0 20Q91 31 111 53Q75 8 180 82L206 149H0Z" fill="#805d65" filter="url(#soft)" opacity=".56"/>
      <path d="M-8 -40Q-13 12 61 65L-8 63Z M20 -71L152 -81Q38 -38 21 7Z" fill="#594f6a" filter="url(#soft)" opacity=".57"/>
      ${fingers(points)}
      <path d="M33 -31Q97 -57 122 -51M49 -24Q103 -40 128 -35M51 43L26 25" fill="none" stroke="#ffefd0" stroke-width="2.3"/>
      <path d="M20 23Q54 46 72 42M37 16L55 23M74 11Q93 21 99 30" stroke="#9c695b" fill="none" stroke-width="1.5" opacity=".62"/>
    </g>
    <path d="${shape}" fill="none" stroke="#563f46" stroke-width="1.1"/>
    <g opacity="${sleeve}">${cloth(index)}</g>
  </svg>`;
  return sharp(Buffer.from(svg)).resize(width * hand.density).png().toBuffer();
}

/** Red carries time, green the dry edge of the line and blue the watery stain spreading ahead of it. */
function arrival() {
  const pixels = Buffer.alloc(width * height * 4);
  const distances = new Float32Array(width * height).fill(Infinity);
  for (const { x, y, along } of handStroke()) {
    const radius = 2.72 + .97 * Math.sin(along * 56) + .6 * Math.sin(along * 25);
    for (let v = Math.floor(y) - 18; v <= y + 18; ++v) {
      for (let u = Math.floor(x) - 18; u <= x + 18; ++u) {
        const d = Math.hypot(u - x, v - y);
        const i = (v + oy) * width + u + ox;
        if (d >= distances[i]) continue;
        distances[i] = d;
        const edge = d - radius + .86 * (chance(u, v) - .5);
        pixels.set([Math.round(255 * along), 255 * smooth(.68 - edge / 1.9), Math.round(255 * Math.exp(-d / 5)), 255], 4 * i);
      }
    }
  }
  return sharp(pixels, { raw }).resize(width * hand.density).png().toBuffer();
}

const cells = [];
for (let i = 0; i <= hand.release; i++) {
  cells.push({ left: (i % columns) * width * hand.density, top: Math.floor(i / columns) * height * hand.density, input: i ? await pose(i) : await arrival() });
}
await sharp({ create: { width: columns * width * hand.density, height: rows * height * hand.density, channels: 4, background: 'transparent' } })
  .composite(cells).png().toFile(path.join(MADE, 'desk/desk-hand.png'));
