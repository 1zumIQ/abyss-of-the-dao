/** Lay the published world on tea-stained silk and pack everything seen before a tap. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chance, clamp, mix, smooth, TILE_OVERLAP, TILE_PIXELS, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';
import { MADE } from '../kit/browser';

const { width: side, chart, sheet } = WONDERS.desk;
const folder = path.join(MADE, 'desk');
mkdirSync(folder, { recursive: true });
const original = (name: string) => sharp(path.resolve(import.meta.dirname, '../originals/desk', name + '.webp'));
type Cell = (typeof sheet)[keyof typeof sheet];
const svg = ([, , w, h]: Cell, body: string) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`,
);
const wash = (id: string, colours: string[], vertical = false) => `<linearGradient id="${id}" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">
  ${colours.map((c, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="#${c}"/>`).join('')}
</linearGradient>`;
const gold = wash('gold', ['493229', 'c18445', 'fff8c6', 'dfad60', '775039', '43282b', 'c6924f']);
const jade = wash('jade', ['1e2a33', '547877', 'b2d7bd', '618b86', '294b4e', '183438', '658381']);

// A line of spun silk, an old gilt edge, and a cloud meander on the part that turns.
const roller = svg(sheet.roller, `<defs>${gold}${jade}
  ${wash('silk', ['372a29', '92724e', 'e5c697', 'ffebbf', 'dfb576', 'a6774a', '63402a', '39232a', '9c7046'])}
  </defs>
  <rect x="20" y="9" width="32" height="413" rx="10" fill="url(#gold)" stroke="#311f28" stroke-width="2"/>
  <rect x="5" y="45" width="62" height="342" rx="6" fill="url(#silk)" stroke="#442d29" stroke-width="2"/>
  ${[0, 1].map(i => `<g transform="${i ? 'translate(0 432) scale(1 -1)' : ''}">
    <rect x="16" y="6" width="40" height="26" rx="9" fill="url(#jade)" stroke="#493422" stroke-width="2"/>
    <ellipse cx="36" cy="13" rx="19" ry="8" fill="#bdd7bb" opacity=".53"/>
    <rect x="12" y="32" width="48" height="11" rx="4" fill="url(#gold)"/>
    <rect x="6" y="45" width="60" height="40" fill="url(#jade)"/>
    <path d="M6 51H66M6 80H66M6 91H66" stroke="url(#gold)" stroke-width="4"/>
    <path d="M6 66Q21 52 30 68Q39 80 47 66T66 63M30 68Q24 78 19 68T30 68M47 66Q55 57 58 64T47 66" fill="none" stroke="#dfb672" stroke-width="2"/>
    <path d="M9 48Q35 56 61 48M19 11Q24 5 35 7" fill="none" stroke="#fbe8ba" stroke-width="1.8"/>
  </g>`).join('')}`);

// The ferrule, wet hairs, lacquered bamboo and the loose ends of the knot. The last hair is at (56, 472).
const pen = svg(sheet.pen, `<defs>${gold}${jade}
  ${wash('bamboo', ['311820', '91431e', 'edaa55', 'c57834', '80321b', '441b19', '30151a', 'c07534'])}
  ${wash('hairs', ['8b674b', 'fff2d4', 'dfc5a2', '826358', '392c2c'])}
  ${wash('ink', ['313442', '161423', '060a14'], true)}
  </defs>
  <path d="M53 46Q25 -4 56 12Q75 22 58 40" fill="none" stroke="#9e3023" stroke-width="6"/>
  <path d="M48 29Q36 6 55 11" fill="none" stroke="#fec284" stroke-width="2"/>
  <rect x="43" y="30" width="26" height="342" rx="6" fill="url(#bamboo)" stroke="#221824" stroke-width="2"/>
  <path d="M47 74L46 308M51 99L50 180M52 195L51 300" stroke="#ffcf7c" stroke-width="1.6" opacity=".8"/>
  <path fill="url(#jade)" d="M41 34Q56 24 71 34V72H41ZM41 303H71L73 366Q56 377 39 366Z"/>
  ${[35, 44, 67, 73, 81, 297, 305, 317, 352, 360].map(y => `<rect x="40" y="${y}" width="32" height="5" rx="2" fill="url(#gold)"/>`).join('')}
  <path fill="url(#gold)" d="M55 324L63 334L56 346L49 334Z M40 365H72L77 382H35Z"/>
  <path fill="url(#hairs)" stroke="#43333a" stroke-width="1.5" d="M37 382Q28 407 39 430Q54 454 56 472C57 455 86 422 75 382Z"/>
  <path fill="url(#ink)" d="M34 408L40 417L40 408L49 423L53 413L54 420L62 411L61 421L75 399L77 410C76 432 59 449 56 472C53 448 33 434 34 408Z"/>
  <path d="M40 388Q29 415 53 449M48 388Q42 411 55 430" fill="none" stroke="#ffedd4" stroke-width="2" opacity=".64"/>
  <path d="M42 48L68 55L69 62L42 59L43 52C25 67 31 115 12 137C20 113 6 85 42 48Z" fill="#ad3223" stroke="#671d19" stroke-width="2"/>
  <path d="M42 50C21 84 28 128 14 153Q35 131 36 99T42 50Z" fill="#da502a"/>
  <path d="M13 135Q27 76 39 58L66 60M46 52L62 54" fill="none" stroke="#ffad67" stroke-width="2"/>
  <circle cx="31" cy="76" r="7" fill="url(#gold)"/>`);

// The narrow vermilion binding and a little jade toggle, seen only on the outermost turn.
const cord = svg(sheet.cord, `<defs>${gold}${jade}
  ${wash('red', ['612221', 'c84a25', 'ed9551', 'b0361a', '82211a', '541923'], true)}
  </defs>
  <path fill="#201621" opacity=".54" d="M18 32Q36 15 127 29Q169 16 231 37L223 61L26 50Z M152 54Q209 96 306 86Q235 105 142 58Z"/>
  <path fill="url(#red)" stroke="#431723" stroke-width="2.5" d="M20 22Q49 16 105 26Q154 16 224 23L230 46Q190 34 116 44Q54 31 17 45Z"/>
  <path d="M20 40Q81 19 221 39M25 27Q63 22 113 29Q178 21 214 26" fill="none" stroke="#f2a25c" stroke-width="2.3"/>
  <path fill="url(#red)" stroke="#481c1b" stroke-width="2.1" d="M127 40Q177 85 251 86L224 90L258 98Q175 97 127 40Z
    M137 41Q211 39 311 68L273 68L316 78Q222 72 137 41Z"/>
  <path d="M160 50Q233 61 287 73M152 63Q194 88 221 91" fill="none" stroke="#ffa76a" stroke-width="2"/>
  <path d="M139 14L165 34L142 63L115 40Z" fill="url(#gold)" stroke="#512216" stroke-width="2.8"/>
  <ellipse cx="140" cy="36" rx="15" ry="14" fill="url(#jade)" stroke="#493228" stroke-width="2"/>
  <path d="M129 34Q132 24 142 25" fill="none" stroke="#fff3cb" stroke-width="2.4"/>`);

const [, , width, height] = sheet.mount;
const map = await sharp(path.resolve(import.meta.dirname, '../../src/ui/art/tiles/0-0-0.avif'))
  .extract({ left: TILE_OVERLAP, top: TILE_OVERLAP, width: TILE_PIXELS, height: TILE_PIXELS })
  .removeAlpha().resize(Math.round(chart.width * width), Math.round(chart.height * height), { fit: 'fill' }).raw()
  .toBuffer({ resolveWithObject: true });
const silk = Buffer.alloc(width * height * 3);
const byte = (n: number) => Math.round(clamp(n, 0, 255));
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const [u, v] = [x - Math.round(chart.x * width), y - Math.round(chart.y * height)];
    const r = Math.hypot(u / map.info.width - .5, v / map.info.height - .5);
    const fibre = (chance(x >> 3, y) - .5) * 8 + (chance(x, y) - .5) * 17;
    const age = 8 * Math.cos(x / 81 + y / 63) + 5 * Math.sin(x / 29 - y / 45) + 10 * (chance(x, 3) - .5);
    const rim = Math.min(x, width - x, y, height - y);
    const value = age + fibre - 34 * Math.exp(-rim / 37);
    const colour = [224 + value, 199 + value, 153 + value];
    if (r < .5) {
      const offset = (v * map.info.width + u) * 3;
      // A little of the indigo washes out of the sea. Keep the four coasts and all the breaks in the ring.
      const [red, green, blue] = map.data.subarray(offset, offset + 3);
      const tide = 1 - smooth((green - 44) / 34);
      const mist = .31 * tide + .096;
      const ink = [red + 7, green + 15, blue + 10];
      const ring = Math.max(0, blue - red - 34) * smooth((r - .398) / .033);
      for (let k = 0; k < 3; k++) {
        const shade = mix(ink[k], colour[k], mist) + ring * [2.6, 1.94, .68][k] + .41 * fibre;
        colour[k] = mix(shade, colour[k], smooth((r - .46) / .037));
      }
    }
    silk.set(colour.map(byte), 3 * (y * width + x));
  }
}
const clouds = Array.from({ length: 12 }, (_, i) => {
  const x = (i % 2 ? 690 : -4) + chance(i) * 67;
  const y = (i * 187) % height;
  return `<path transform="translate(${x} ${y}) scale(${.45 + chance(i, 87) * .7})"
    d="M-35 26Q3 29 66 14Q47 -3 72 -16Q87 -24 100 -10C111 -48 166 -20 133 4Q152 2 162 14Q211 15 255 2Q186 26 122 22Q71 20 -35 26Z
    M84 7Q55 1 78 -9Q96 -17 101 6Q100 -20 124 -20Q151 -17 125 -8Q117 -2 127 9Q115 7 99 14Q69 17 50 22" />`;
}).join('');
// The three characters on the mounting, 玄天界, and the cutter's two seals. All lines are part of the drawing.
const ornament = svg(sheet.mount, `
  <g fill="none" stroke="#805b39" stroke-width="1.6" opacity=".48">${clouds}</g>
  <path d="M0 0H928V15H0ZM0 465H928V480H0Z" fill="#8b653d"/>
  <path d="M0 8H928M0 472H928M29 0V480M900 0V480" stroke="#edc887" stroke-width="3"/>
  <path d="M0 21H928M0 459H928M47 0V480M881 0V480" stroke="#896136" stroke-width="1.5"/>
  <g transform="translate(754 84) scale(1.23)" fill="#382922">
    <path d="M22 0Q44 4 32 15ZM0 20Q23 20 53 13L63 19Q25 21 8 26ZM30 21L36 26L17 42L37 38L43 29L50 34L20 58L48 53L41 45Q58 52 57 65L50 59L13 65L8 58Q19 56 32 42L12 49L7 42Q24 32 30 21Z"/>
    <path d="M10 86Q37 85 45 81L52 86L36 89L33 105Q46 104 56 100L62 106L34 109Q39 121 66 139L53 140Q46 138 31 113Q25 135 0 143Q19 130 24 111L4 115L1 109L26 106L27 90L14 91Z"/>
    <path fill-rule="evenodd" d="M10 160L17 162L48 157L54 160L49 187L43 185L17 189L14 192Z M17 166L18 184L44 181L46 162Z M27 164L33 164L32 184L27 185ZM16 174L46 169L46 173L16 177Z M28 185L35 187Q17 207 0 209Q17 199 28 185ZM33 187Q45 197 67 201L57 207Q45 208 32 190Z M18 201L25 198Q28 216 10 226Q20 213 18 201ZM37 197L44 201L41 227L37 225Z"/>
  </g>
  <path fill="#a03220" d="M807 375L835 374L836 408L806 409Z M141 310L164 307L165 353L142 355Z"/>
  <path fill="none" stroke="#e1b681" stroke-width="2.3" d="M812 402V381H828V389H819V401H827V394M146 316V347H160V326H152V339M152 319L161 317"/>`);
const mount = await sharp(silk, { raw: { width, height, channels: 3 } }).composite([{ input: ornament }]).png().toBuffer();
const at = ([left, top]: Cell, input: Buffer) => ({ left, top, input });
const pine = await original('island').resize(sheet.pine[2]).png().toBuffer();
await sharp({ create: { width: side, height: side, channels: 4, background: 'transparent' } }).composite([
  at(sheet.table, await original('table').png().toBuffer()), at(sheet.mount, mount),
  at(sheet.pine, pine), at(sheet.pen, pen), at(sheet.roller, roller), at(sheet.cord, cord),
]).png().toFile(path.join(folder, 'desk.png'));
