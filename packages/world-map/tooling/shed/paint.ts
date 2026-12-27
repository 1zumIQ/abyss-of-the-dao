/** The two skins share a drawing. Between the rows of scales the colour is that of the water underneath. */
import path from 'node:path';
import { chance, mix, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { MADE, onPage } from '../kit/browser';

const { action, bank, paving } = WONDERS.shed;
const repeat = (count: number, draw: (i: number) => string) => Array.from({ length: count }, (_, i) => draw(i)).join('');
const washes = {
  pearl: ['#fffcdfd8', '#f7e9c576', '#f2efd530', '#edfffa0a', '#d9f8e918', '#e7efdb5a', '#49828280'],
  rim: ['#fae6b1', '#fffbee', '#daf2ef', '#fcf4d3', '#bd9d70'],
  jade: ['#254f42', '#75a458', '#b0c967', '#599363', '#2b7961', '#175350', '#f3dc99', '#77ada0', '#2d5155'],
  leaf: ['#dbd390', '#959d53', '#66744e', '#405843', '#253f3f'],
  chin: ['#775e36', '#f4c582', '#fff0c0', '#b1cab0', '#578887', '#2e4c4e'],
  amber: ['#723219', '#e29034', '#ffce65', '#fff6a1'],
};
const gradients = Object.entries(washes).map(([name, colours]) =>
  `<linearGradient id="${name}" x2="0" y2="1">${colours.map((colour, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`).join('')}</linearGradient>`
).join('');

/** The folds turn some rows over onto the long, broad belly plates. */
const edge = `M86 29 Q130 11 190 34 L262 29 Q286 38 325 40 L415 21 L460 32 L499 26 Q555 45 660 34
 L720 40 L792 24 L838 32 Q921 56 976 35 L1012 37 L1066 26 L1132 40 L1224 32 L1272 47 Q1308 51 1375 30
 L1429 37 L1477 28 Q1544 47 1612 36 L1638 42 Q1701 28 1776 57 L1833 51 L1897 76 L1854 83 L1870 102 L1838 116
 L1902 133 Q1845 173 1761 149 L1729 165 L1651 158 Q1622 169 1576 151 L1512 164 L1440 156 L1371 180 L1335 163
 Q1305 143 1244 162 L1173 156 L1131 181 L1048 162 L1007 174 L960 165 Q854 147 799 172 L704 161 L672 173
 L602 158 L525 170 L474 156 Q423 152 366 171 L277 157 Q195 188 136 176 L86 185 Q38 166 51 108 L21 88 L43 77 L27 51 L68 60Z`;
const plates = repeat(76, (i) => {
  const x = 102 + i * 23.4;
  const fold = 17 * Math.sin(i * .22) + 13 * Math.sin(i * .41) + 4 * chance(i);
  const y = 129 + fold;
  return `<g transform="translate(${x} ${y}) skewX(${fold * .77})">
    <path d="M-2 -3 Q6 -12 21 -6 Q27 23 12 72 L-9 70 Q4 22 -2 -3" fill="#f4efc0" opacity="${.09 + .24 * chance(i, 2)}"/>
    <path d="M21 -6 Q28 27 8 69 Q22 25 17 -3 Q7 -8 -2 -3" fill="#fffbe2" opacity=".79"/>
    <path d="M-2 1 Q7 27 -8 61 Q13 28 -2 1" fill="#516e63" opacity=".58"/>
  </g>`;
});
const lace = repeat(51, (i) => repeat(7, (j) => {
  const k = j + .5 * (i % 2);
  const x = 40 + i * 37 + 11 * Math.sin(.32 * i + k * .63) + 3 * chance(i, j);
  const y = 19 + k * (20 + 2 * Math.sin(i * .31)) + 11 * Math.sin(.23 * i) + 4 * chance(j, i);
  const glint = chance(i, 12, j);
  return `<g transform="translate(${x} ${y}) scale(1.44 1.36) rotate(${9 * Math.sin(i * .21) + 5 * glint})">
    <path d="M-22 1 Q-12 -13 1 -14 Q15 -13 26 0 L2 14Z" fill="#fff4c7" opacity="${glint ** 2 * .29}"/>
    <path d="M-16 -10 Q4 -25 25 0 Q0 22 -14 8 Q6 17 21 0 Q3 -20 -16 -10" fill="#3f6c67" opacity="${.23 + glint * .41}"/>
    <path d="M-3 -14 Q15 -13 26 0 Q13 12 -1 15 Q10 6 21 0 Q12 -9 -3 -14 M-7 1 L9 -3 L0 1Z" fill="#fffce1" opacity="${.38 + .6 * glint}"/>
  </g>`;
}));
const folds = repeat(18, (i) => {
  const x = 164 + i * 93 + 57 * chance(i);
  const tilt = 70 * (chance(i, 94) - .5);
  return `<g transform="translate(${x} 100) scale(1 ${i % 3 === 0 ? -1 : 1}) skewX(${tilt})" opacity="${.15 + .26 * chance(i, 6)}">
    <path fill="#496d69" d="M-9 -88 L14 -82 Q-17 -27 23 68 Q-29 -25 -9 -88"/>
    <path fill="#fff6ce" d="M5 -91 L17 -88 Q-4 14 28 68 Q-13 -31 5 -91 M-24 -82 Q-16 -39 -31 -9 L-25 -54Z"/>
  </g>`;
});

/** A hollow, doubled-back cuff. A broken lip catches against the stone and the far wall can be seen through it. */
const membrane = `
<clipPath id="cut"><path clip-rule="evenodd" d="${edge}
  M94 49 L137 58 Q176 91 133 138 L85 153 L67 127 L74 98Z
  M256 78 L301 53 L277 81 L317 94 L291 104 L284 127 L278 99Z
  M692 74 L722 91 L773 69 L746 90 L800 87 L703 118Z
  M1294 59 L1356 81 L1342 96 L1323 85 L1294 91 L1313 75Z
  M1634 114 L1677 73 L1723 84 L1756 68 L1696 117 L1665 103Z"/></clipPath>
<g clip-path="url(#cut)">
  <path d="${edge}" fill="url(#pearl)"/>
  ${lace}${plates}${folds}
  <path d="M16 70 L211 64 Q337 98 560 68 T935 80 L792 85 Q637 62 555 76 Q393 114 220 72Z
    M759 131 Q992 95 1122 117 T1560 84 L1421 112 Q1211 146 1180 136 Q977 90 759 131" fill="#fff9de" opacity=".49"/>
  <path d="${edge}" fill="none" stroke="url(#rim)" stroke-width="7"/>
</g>
<path fill="#224f50" opacity=".59" d="M46 64 Q78 13 141 46 Q190 69 158 124 Q144 151 117 155 L76 163 L39 133 L26 90Z"/>
<path fill="url(#pearl)" d="M53 104 Q85 18 124 38 Q188 53 174 94 L153 127 L144 96 L88 88 L100 79 L36 128Z"/>
<path fill="#ffe9bb" d="M27 38 L86 36 Q159 0 185 69 L161 52 Q137 39 94 45 L45 69 L54 51Z
  M36 70 L28 114 L76 157 L111 155 Q139 148 172 101 Q146 161 111 174 L69 169 L55 152 L32 161 L44 139 L16 120Z"/>
<path fill="#fffeea" d="M26 91 Q68 21 139 41 Q89 14 48 53 L32 51 L42 65Z M25 99 L53 133 Q106 181 145 133 L118 162 L120 170 Q34 158 25 99Z"/>
<path fill="#c6ece1" d="M81 162 Q149 158 157 77 L151 62 L169 74 L157 70 Q177 154 88 168Z M182 58 L213 37 L173 46Z"/>
<path fill="none" stroke="#f0f0d6" stroke-width="2.9" opacity=".69" d="M39 91 L57 119 L84 123 L110 113 L141 130 M72 58 L126 73 L141 98 L119 116 M68 141 L84 123 M35 70 L54 88 L47 100 M130 128 L103 138 L117 149 M58 118 L53 137"/>
<path fill="#ffffe7" d="M13 141 L42 126 L97 173 L123 165 L106 183 L53 166 L45 142Z M57 64 L86 21 L125 30 L153 16 L132 36 L92 34 L80 53Z
 M189 42 L326 35 L248 42 L253 46 L200 53Z M340 144 Q372 193 470 151 L433 163 L453 167 L415 177Z M1079 139 L1206 131 L1146 142 L1112 181Z M1695 146 L1876 92 L1852 80 L1892 90 L1834 104Z"/>
<path fill="#fff8d7" d="M137 170 Q181 188 265 160 L209 180 L222 171 L189 179Z M1753 148 L1836 143 L1898 130 L1833 154 L1850 146Z"/>`;

/** Willow green above, with paired leaf markings, a thin straw stripe and blue reflected light underneath. */
const neck = `
<rect x="0" y="24" width="960" height="128" fill="url(#jade)"/>
${repeat(11, i => `<g transform="translate(${i * 94 - 18} 26)">
  <path fill="#234f43" opacity=".82" d="M0 -3 Q33 9 45 61 L34 49 L26 56 Q16 18 -11 1Z M52 -2 L75 -2 L86 15 L72 35Z"/>
  <path fill="#dbe580" d="M-5 -2 Q20 15 24 37 L13 23 L22 41 L3 17Z M48 28 L58 45 L45 37Z"/>
  <path fill="#adc965" d="M51 3 L76 17 L65 24Z"/>
</g>`)}
${repeat(52, i => repeat(7, j => `<path transform="translate(${i * 19 - (j % 2) * 9} ${32 + j * 14})" d="M14 -8 Q-3 -8 -8 2 Q3 12 16 6 Q0 14 -11 3 Q-8 -9 14 -8" fill="${j > 4 ? '#1f4e45' : '#fff3bc'}" opacity="${.11 + .41 * chance(i, j)}"/>`))}
<path d="M0 96 Q90 103 263 94 T535 93 T960 91 L960 99 Q760 102 535 97 T263 100 T0 101Z" fill="#ece599"/>
<path d="M0 32 Q163 37 252 29 L181 41Z M418 38 L513 33 L602 37Z M627 29 L847 33 L747 37Z" fill="#fff9c6"/>`;

/** Both jaws are drawn in register. The lip closes at (266,108), with the hinge at (93,100). */
const head = `
<path fill="#203c34" d="M20 42 Q73 40 114 26 Q156 9 203 45 L227 66 Q275 74 283 94 L276 114 L207 128 L106 128 Q83 151 31 148 L46 95Z"/>
<path fill="url(#jade)" d="M5 29 Q77 42 109 27 Q159 17 192 43 Q212 65 230 71 Q285 80 276 104 L212 116 L125 116 Q81 152 12 151 Q49 118 38 80Z"/>
<path fill="#255945" d="M24 40 Q58 38 105 64 L81 32 Q134 38 151 64 Q125 58 151 91 Q131 119 61 121 L110 77 L83 94Z"/>
<path fill="#0f463c" d="M48 106 Q100 100 126 75 L159 62 L194 78 Q169 104 128 102 L80 122Z"/>
<path fill="#c9d982" d="M40 70 Q94 52 117 86 L92 75 L106 85 Q79 75 40 70 M118 38 Q187 24 218 74 L187 58 L153 58Z"/>
<path fill="#92b058" d="M96 32 Q137 24 154 52 Q118 26 88 46 M164 31 L203 56 L177 51Z M185 78 L235 72 L271 93 L234 92 L228 101Z"/>
<path fill="#e4dd90" d="M12 97 Q93 101 129 82 Q92 106 15 101 M106 37 Q156 7 194 49 Q164 25 124 39 L139 34Z"/>
<path fill="#fff1ab" d="M110 63 Q137 46 167 56 L137 57Z M169 40 L202 54 L215 71 L197 58Z M220 71 Q265 75 272 94 L232 76Z"/>
<path fill="#ede3aa" d="M53 137 Q94 112 129 105 L190 96 Q222 103 245 95 L275 97 L274 105 Q225 115 187 110 L134 114Z"/>
<path fill="#966b45" d="M139 100 L150 113 L144 111Z M179 97 L189 110 L182 109Z M218 97 L224 110 L218 111Z M250 95 L254 110 L248 108Z"/>
<path fill="#173932" d="M64 130 Q115 105 156 110 Q246 112 278 103 Q260 120 173 118 Q112 114 64 130 M239 85 Q253 78 257 87 Q246 94 239 85"/>
<path fill="#fbf3b9" d="M235 86 Q241 76 258 83 L245 82Z M98 107 L119 99 L113 105Z M126 95 L143 86 L155 92Z"/>
<path fill="#1d392f" d="M131 80 Q146 46 184 58 L195 69 Q192 96 164 100 Q139 97 131 80"/>
<circle cx="167" cy="77" r="18" fill="url(#amber)"/>
<circle cx="171" cy="76" r="12.7" fill="#172224"/>
<circle cx="164" cy="69" r="4.9" fill="#fffde8"/><circle cx="177" cy="80" r="2" fill="#8bd6c3"/>
<path fill="#f7e8a5" d="M136 83 Q159 115 190 89 Q157 104 136 83 M144 63 Q163 45 185 61 Q163 53 144 63"/>
<path fill="#467b4d" d="M51 52 L86 61 L63 61Z M39 116 L66 105 L77 108Z M123 49 L141 54 L132 56Z"/>`;
const jaw = `
<path fill="#334747" d="M17 135 Q102 115 117 100 L275 104 Q273 140 188 142 Q97 166 17 151Z"/>
<path fill="url(#chin)" d="M28 132 Q99 110 134 107 L274 107 Q251 139 180 139 Q117 153 27 150Z"/>
<path fill="#7b4331" d="M81 114 Q98 95 264 104 Q263 116 177 114Z"/>
<path fill="#fff5ca" d="M107 125 Q197 112 265 114 Q232 126 199 122 L161 129 L168 122Z"/>
<path fill="#64847b" d="M129 116 L150 144 L143 141Z M174 113 L183 141 L177 138Z M211 113 L217 133 L213 132Z M244 113 L244 129 L240 128Z"/>`;
const tongue = `<path fill="#963722" d="M8 41 Q102 56 162 37 L218 45 L245 64 L211 51 L162 47 Q89 68 8 48Z M148 41 Q197 21 247 34 L222 24 L183 25Z"/>
<path fill="#fcab68" d="M30 45 Q101 53 168 38 L113 51Z"/>`;

/** A few cuts on the rock behind the grass, the facing edges of the paving and the moss at the pine roots.
 * Drawn directly on the 30-pixel study, with the original stone left between strokes. */
const stone = `
<g transform="translate(-${paving[0]} -${paving[1]})">
  <path fill="#203639" opacity=".48" d="M183 453 Q244 417 255 368 L261 407 L288 419 L306 393 L309 413 L371 435 L429 447 L459 490 L329 512 L210 470Z" filter="url(#soft)"/>
  <path fill="#47524c" opacity=".58" d="M188 450 L223 433 L258 404 L235 437 L200 448 L188 461 M305 411 L347 439 L322 422 L337 452 L282 435Z"/>
  <path fill="#a1ad87" opacity=".48" d="M171 445 L221 428 L241 411 L214 436 M230 479 L277 438 L256 465 L241 464 M298 421 L303 445 L328 453 L308 440Z"/>
  <path fill="#1a3338" opacity=".6" d="M351 418 L386 391 L455 426 L448 438 L465 479 L425 500 L415 466 L378 461 L378 431Z
    M460 451 L473 453 L482 484 L501 488 L525 507 L484 500Z"/>
  <path fill="#627479" opacity=".52" d="M356 410 L384 381 L412 386 L444 405 L424 408 L409 422 L372 413Z M437 429 L457 426 L467 443 L458 478 L443 456Z"/>
  <path fill="#8a9891" opacity=".58" d="M366 400 L391 383 L410 391 L404 397 L427 394 L433 402 L407 397 L398 403Z M423 429 L457 429 L450 434 L432 435Z M469 447 L481 446 L512 489 L492 476Z"/>
  <path fill="#2b3340" opacity=".46" d="M373 535 L443 536 L467 525 L460 511 L473 522 L509 529 L535 525 L512 536 L454 529 L436 544Z
    M488 486 L500 489 L518 507 L575 511 L611 498 L589 517 L587 534 L551 511 L514 514Z M630 522 L674 528 L723 509 L683 529 L705 535 L695 543Z"/>
  <path fill="#fffae9" opacity=".72" d="M357 525 L391 514 L444 522 L396 519Z M440 511 L481 503 L466 510 L510 509 L459 515Z
    M527 504 L574 489 L617 496 L570 495Z M593 521 L614 513 L641 526 L618 519Z M660 514 L679 517 L718 511 L701 519Z M712 548 L779 539 L752 547Z"/>
  ${repeat(145, (i) => {
    const rock = i < 58;
    const x = rock ? 370 + 79 * chance(i) : 242 + 251 * chance(i);
    const y = (rock ? 389 + (x - 383) * .28 : 484 + (x - 280) * .14) + 22 * chance(i, 1) + Math.sin(.18 * x) * 4;
    return `<path d="M-8 3 L-5 -3 L3 -6 L10 0 L6 4Z" transform="translate(${x} ${y}) scale(${.27 + .73 * chance(i, 3)})"
      fill="${['#364c40', '#556a45', '#b0a75f', '#d0c67d', '#728355'][i % 5]}" opacity="${.3 + .5 * chance(i, 2)}"/>`;
  })}
  <path fill="#dcd48f" d="M372 390 L391 380 L400 384 L386 385Z M405 391 L412 387 L420 398Z M455 434 L470 444 L462 444Z M295 495 L307 481 L317 487Z M450 510 L473 506 L452 515Z"/>
  <path fill="#cf7a8a" d="M424 480 Q434 465 438 478 Q434 489 424 480 M523 524 Q536 512 541 524 L533 528Z M491 510 L477 513 L480 507Z"/>
  <path fill="#ffd6d4" d="M425 479 Q427 471 438 475 L432 478Z M523 523 L532 518 L540 523Z M477 510 L485 507 L482 511Z"/>
</g>`;

/** Two tufts in the crack. The short blades along its near lip hide the neck. */
function grass(front: boolean) {
  const root = front ? 162 : 131;
  return `
  <ellipse cx="151" cy="${root}" rx="106" ry="23" fill="#0e2a29" opacity=".38" filter="url(#soft)"/>
  ${repeat(54, (i) => {
    const f = Number(front);
    const x = 77 + 142 * chance(i, f, 0);
    const y = root + 12 * chance(i, f, 1) + 9 * Math.sin(x * .05);
    const to = (x - 142) * .74 + (chance(i, f, 2) - .5) * 59;
    const h = (front ? 82 : 98) * (.34 + .66 * chance(i, f, 3));
    const w = mix(2.8, 12, chance(i, f, 4));
    const bend = to * .32 - h * .17;
    return `<g transform="translate(${x} ${y})">
      <path d="M0 0 Q${bend} ${-h} ${to} ${-h * .86} Q${bend + w} ${-h * .88} ${w} 2" fill="url(#leaf)"/>
      <path d="M0 0 Q${bend} ${-h} ${to} ${-h * .86} Q${bend + 6} ${-h + 4} 0 0" fill="${i % 5 ? '#adb16b' : '#dadb9c'}" opacity="${.2 + .67 * chance(i, 51)}"/>
    </g>`;
  })}
  ${repeat(92, i => `<path transform="translate(${35 + 225 * chance(i, 31)} ${root + 6 * Math.sin(i) + 18 * chance(i, 32)}) rotate(${127 * chance(i)})"
    d="M-4 3 Q-12 -10 6 -5 Q11 3 -4 3" fill="${['#78854f', '#b3ac65', '#526741', '#314f3e'][i % 4]}" opacity=".34"/>`)}`;
}

const part = ([x, y, width, height]: readonly number[], lines: string, view = [width, height]) =>
  `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 ${view.join(' ')}" preserveAspectRatio="none">${lines}</svg>`;
const folder = path.join(MADE, 'shed');
await onPage('tooling/kit/page.html', async (page) => {
  async function draw(name: string, { width, height }: { width: number; height: number }, lines: string) {
    await page.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>${gradients}
        <filter id="soft"><feGaussianBlur stdDeviation="10"/></filter>
        <filter id="brush" color-interpolation-filters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".037 .061" numOctaves="4" seed="54" result="paper"/>
          <feDisplacementMap in="SourceGraphic" in2="paper" xChannelSelector="R" yChannelSelector="G" scale="8"/>
          <feGaussianBlur stdDeviation="1.22"/>
        </filter>
      </defs><g filter="url(#brush)">${lines}</g></svg>`);
    await page.locator('body > svg').screenshot({ path: path.join(folder, `${name}.png`), omitBackground: true });
  }
  await draw('shed-bank', bank, part(bank.wisp, membrane, action.cast.slice(2)) + part(bank.behind, grass(false)) + part(bank.before, grass(true)) + part(bank.stone, stone));
  await draw('shed', action, part(action.cast, membrane) + part(action.neck, neck) + part(action.head, head) + part(action.jaw, jaw) + part(action.tongue, tongue));
}, { viewport: { width: action.width, height: bank.height } });
