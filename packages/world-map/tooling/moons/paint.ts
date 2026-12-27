/** Paint the markings, scales, gill covers and rays of the carp on the same sheet its shader reads. */
import { CARP_SHEET, chance, mix } from '@daoyuan/world-map/ui/tooling';
import { onPage } from '../kit/browser';

const { width, height, flank, tail, dorsal, fin } = CARP_SHEET;
const repeat = (count: number, one: (i: number) => string) => Array.from({ length: count }, (_, i) => one(i)).join('');

/** The angle round the flank runs down the sheet. Fewer, narrower scales cover the wrist of the tail. */
function scales() {
  return repeat(29, (column) => {
    const near = 1 - column / 29;
    const count = Math.ceil(8 + 11 * near);
    return repeat(count + 1, (row) => {
      const x = 732 - column * (16.4 + 2.8 * column / 28) - 13 * Math.sin(row / count * Math.PI) + 6 * chance(row, column);
      const y = 306 * (row - .5 * (column % 2)) / count + 6 * chance(column, row);
      const depth = Math.abs(y / 153 - 1);
      const light = chance(row, column, 2);
      const glint = light > .81 ? '#fffad5' : '#ffeab3';
      return `<g transform="translate(${x} ${y}) scale(${.82 + .33 * near} ${17 / count}) rotate(${8 * (light - .5)})">
        <path d="M-6 -16 Q12 -16 16 0 Q13 15 -6 17" fill="url(#scale)" opacity="${.12 + .39 * light}"/>
        <path d="M-2 -16 Q13 -14 16 0 Q13 15 -4 17 Q17 17 19 0 Q18 -13 -2 -16" fill="#462826" opacity="${.25 + depth * .28}"/>
        <path d="M4 -14 Q18 -6 14 4 Q10 -7 4 -14 M8 11 Q13 7 14 3 L14 6 Q10 13 8 11" fill="${glint}" opacity="${.1 + light ** 2 * .82}"/>
        <path d="M-4 1 L9 -4 L5 0 Z" fill="#fffbe3" opacity="${light ** 5 * .9}"/>
      </g>`;
    });
  });
}

const skin = `
<rect x="-4" y="-4" width="744" height="314" fill="url(#flank)"/>
<path fill="#b34322" d="M8 146 Q42 61 138 4 L351 -3 Q344 33 317 46 Q318 78 295 85 L279 81 Q256 140 210 115 L185 146 Q147 89 109 106 L75 93Z"/>
<path fill="url(#rust)" d="M335 0 Q321 77 379 112 Q395 90 422 122 L430 146 Q484 165 506 109 L503 84 Q534 49 566 60 L553 9 L551 -5Z"/>
<path fill="#d97132" d="M556 111 Q610 86 623 40 L749 7 L750 202 Q688 238 660 182 Q651 145 610 159 L597 137 Q557 154 556 111"/>
<path fill="#195256" opacity=".68" d="M252 12 Q302 67 351 55 L367 28 Q418 35 429 16 L543 28 L568 12 Q623 22 662 8 L665 -6 L241 -4Z"/>
<path fill="#16474a" opacity=".71" d="M263 105 Q278 85 302 92 Q326 124 319 151 L301 158 Q278 126 262 145 Q242 128 263 105 M492 38 Q506 25 547 46 L573 102 Q549 114 535 84 L496 76Z M580 167 Q601 151 630 171 Q644 217 611 219 L591 202 L565 197Z"/>
<path fill="#fff5c9" opacity=".53" d="M174 197 Q328 145 443 188 Q567 229 673 186 Q555 251 465 227 Q253 203 193 251Z"/>
${scales()}
<path fill="url(#cheek)" d="M-5 -4 L154 -4 Q225 33 198 92 Q227 159 178 226 Q147 257 144 310 L-5 310Z"/>
<path fill="url(#rust)" d="M-2 83 Q30 108 54 83 Q122 66 126 99 L134 126 Q173 116 168 71 L186 42 Q180 14 172 -5 H-4Z"/>
<path fill="#ffe3a3" d="M26 76 Q54 42 108 42 Q128 21 168 26 Q69 2 26 76 M85 79 Q134 56 159 70 Q153 45 108 68Z"/>
<path fill="#733323" d="M123 52 Q166 65 186 119 Q198 148 173 203 L183 172 Q164 207 118 234 Q168 192 178 144 Q176 86 123 52 M168 216 Q213 163 197 110 Q224 160 168 216"/>
<path fill="#ffe7a8" d="M132 70 C190 105 167 178 136 207 Q169 157 149 163 Q171 130 132 70 M199 89 Q224 159 175 220 Q217 148 199 89"/>
<path fill="#c15024" opacity=".57" d="M122 47 Q112 83 168 126 L156 119 Q179 170 117 202 Q161 170 137 134 Q83 82 23 122 Q42 61 122 47"/>
<path fill="#a44f28" opacity=".44" d="M28 194 L71 178 Q89 197 132 171 Q105 197 71 191 L127 221 Q83 226 28 194 M155 64 Q191 69 199 100 Q169 93 155 64"/>
<path fill="#843a24" d="M69 92 L100 79 L110 83 Q79 84 69 92 M111 118 Q137 125 141 152 L128 138 L112 141Z"/>
<path fill="#fffece" opacity=".66" d="M101 174 Q127 144 150 151 Q145 173 123 187 L124 179 L109 191Z M70 210 L105 183 Q122 196 70 210"/>
<path fill="#9c5025" d="M57 133 Q81 96 124 130 Q104 103 86 105 Q64 109 57 133 M0 161 Q16 177 66 172 L84 180 Q73 185 66 180 Q21 181 0 172"/>
<path fill="#ffefc9" d="M3 149 Q18 164 52 157 Q27 173 4 160 M0 189 Q28 193 52 182 Q27 207 0 198"/>
<path fill="#783c2b" d="M29 123 Q45 108 51 117 Q45 128 29 123"/>
<path fill="#70261d" d="M65 135 Q82 104 134 125 L114 125 Q124 149 96 153 Q68 153 65 135"/>
<circle cx="91" cy="133" r="17" fill="#43261c"/><circle cx="91" cy="134" r="15" fill="url(#eye)"/>
<circle cx="89" cy="133" r="11.5" fill="#051b25"/>
<circle cx="84" cy="128" r="3.7" fill="#fffbe4"/><circle cx="96" cy="137" r="1.7" fill="#ceefe8"/>
<path fill="#ffebbe" d="M67 141 Q92 163 112 145 Q81 170 67 141 M58 123 Q79 89 128 116 Q85 99 58 123"/>
<path fill="#cb7434" d="M211 178 Q254 211 231 260 Q225 213 202 208Z"/>
<path fill="#ffe4ac" d="M184 179 Q229 199 216 240 Q213 204 184 179"/>
${repeat(470, (i) => `<path transform="translate(${736 * chance(i, 17)} ${306 * chance(i, 19)}) rotate(${chance(i, 8) * 43 - 16}) scale(${.4 + chance(i, 2) ** 3 * 3})"
    fill="${i % 2 ? '#542c26' : '#fff7d1'}" opacity="${.1 + .47 * chance(i, 28) ** 2}" d="M-3 0 L6 -1 L0 2Z"/>`)}
`;

/** The soft webs between the rays let the blue of the lake through. The long upper ray splits at its tip. */
const fork = 'M7 154 C140 144 148 19 309 27 Q384 31 462 4 C432 47 342 51 303 73 Q402 53 447 26 C419 79 324 67 288 113 Q339 90 359 98 C316 104 266 186 191 183 C242 191 283 220 314 277 Q336 319 421 345 C384 348 350 332 335 330 L374 356 Q290 329 264 305 Q284 346 332 364 C213 344 205 276 150 254 Q97 215 7 226Z';
const crest = 'M11 123 Q30 69 122 12 L111 41 Q141 30 165 12 L159 36 L196 24 Q202 48 240 44 Q259 68 302 64 Q321 89 361 79 Q395 103 440 103 L407 128Z';
const wing = 'M15 25 C123 -1 132 56 215 54 Q296 42 411 115 L352 100 Q383 117 403 142 Q341 116 286 121 L351 142 Q320 146 319 161 L279 155 L297 170 Q257 174 253 189 Q182 167 142 120 C102 90 50 88 15 66Z';
const web = (name: string, outline: string, lines: string, border: string) => `
  <clipPath id="${name}"><path d="${outline}"/></clipPath>
  <path d="${outline}" fill="url(#web)" stroke="#913d22" stroke-width="2.4" opacity=".86"/>
  <g clip-path="url(#${name})">${lines}</g>
  <path d="${border}" fill="none" stroke="#ffefb0" stroke-width="4" stroke-linecap="round"/>`;
function ray(i: number, path: string) {
  return `<path d="${path}" stroke="#80331e" fill="none" stroke-width="${2 + chance(i) * 7}" opacity="${.17 + .24 * chance(i, 4)}"/>
    <path d="${path}" transform="translate(0 -2)" stroke="#ffe2a3" stroke-width="${.8 + chance(i, 6) * 2.4}" fill="none" opacity="${.17 + chance(i, 2) * .65}"/>`;
}
const flukes = web('tail', fork, repeat(43, (i) => {
  const v = i / 42;
  const high = i < 23;
  const k = high ? i / 23 : (i - 23) / 19;
  const y = mix(151, 225, v);
  return ray(i, high
    ? `M0 ${y} C162 ${y - 8} 184 ${mix(22, 189, k)} 315 ${mix(24, 170, k)} Q375 ${mix(27, 75, k)} 472 ${mix(5, 15, k)}`
    : `M0 ${y} C215 ${y - 5} 212 ${mix(181, 320, k)} 315 ${mix(258, 365, k)} L438 ${mix(347, 385, k)}`);
}), 'M6 154 C140 144 148 19 309 27 Q384 31 462 4 M283 304 Q311 339 332 364');
const ridge = web('ridge', crest, repeat(26, (i) => ray(i, `M${13 + i * 14} 134 Q${48 + i * 14} 73 ${158 + i * 13} -18`)), 'M11 123 Q30 69 122 12 M111 41 Q141 30 165 12');
const paddle = web('wing', wing, repeat(26, (i) => ray(i, `M4 ${16 + i * 2} C182 ${-16 + 6.4 * i} 140 ${61 + 5.7 * i} 223 ${52 + 5.8 * i} Q296 ${42 + 8 * i} 415 ${115 + 5 * i}`)), 'M15 25 C123 -1 132 56 215 54 Q296 42 411 115');

const part = ([x, y, w, h]: readonly number[], lines: string) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" overflow="hidden">${lines}</svg>`;
const washes = {
  flank: ['#4d3730', '#c75529', '#de9445', '#f0cc8c', '#ffefbb', '#e4dbc2', '#94bfba', '#587b7c'],
  rust: ['#621f15', '#be3c16', '#ee6d2a', '#ec9b43'],
  cheek: ['#96442a', '#d78840', '#f2bd65', '#ffecb9', '#ccdbb8', '#92bdb5'],
  eye: ['#744323', '#ffc55a', '#fcf0b9'],
  scale: ['#683318', '#b26337', '#ffce75', '#fff4c4'],
  web: ['#883b26', '#b34422', '#de7533de', '#f1cb96a3', '#ffeac7b2'],
};
const gradients = Object.entries(washes).map(([name, colours]) => `<linearGradient id="${name}" x2="${name === 'web' ? 1 : 0}" y2="${name === 'web' ? .09 : 1}">${colours.map((colour, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`).join('')}</linearGradient>`).join('');
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>${gradients}
  <filter id="brush" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".058 .089" numOctaves="3" seed="17" result="grain"/>
    <feDisplacementMap in="SourceGraphic" in2="grain" xChannelSelector="R" yChannelSelector="B" scale="7"/>
    <feGaussianBlur stdDeviation=".79"/>
  </filter>
</defs><g filter="url(#brush)">${part(flank, skin)}${part(tail, flukes)}${part(dorsal, ridge)}${part(fin, paddle)}</g></svg>`;
await onPage('tooling/kit/page.html', async (page) => {
  await page.setContent(`<style>body{margin:0}</style>${sheet}`);
  process.stdout.write(await page.locator('body > svg').screenshot({ omitBackground: true }));
}, { viewport: { width, height } });
