/** The forgotten room. The paths here are the original drawings, in pixels of the roof traced below. */
import path from 'node:path';
import sharp from 'sharp';
import { chance, FINEST_LEVEL, mix, smooth, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { MADE, onPage } from '../kit/browser';

const { tile: { column, row, left, top, side, height, scale }, sheet } = WONDERS.tenth;
const { x, y, cell, columns, enters, turns, reaches, drawn, falls } = sheet;
const repeat = (count: number, paint: (i: number) => string) => Array.from({ length: count }, (_, i) => paint(i)).join('');

/** Foreground runs left to right, into shadow at the near corner. */
const wash = (name: string, colours: string[], down = false) => `<linearGradient id="${name}" x2="${down ? 0 : 1}" y2="${down ? 1 : 0}">
  ${colours.map((colour, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`).join('')}
</linearGradient>`;
const opening = 'M81 235L81 205Q83 202 87 201L90 196L99 195L103 193L108 195L118 196L120 200Q125 202 126 205L126 235Z';
const defs = `
  ${wash('post', ['#2c2621', '#ae9163', '#faf3c9', '#c2af89', '#766652', '#292528'])}
  ${wash('gold', ['#674421', '#dfac51', '#ffefad', '#b98034', '#ffdc85', '#845a2b'])}
  ${wash('beam', ['#201f21', '#5a4128', '#b9843c', '#f4cd76', '#8a5929', '#2a2726'], true)}
  ${wash('side', ['#192732', '#334449', '#73634a', '#414a46', '#20343c'], true)}
  ${wash('robe', ['#472726', '#271e22', '#2b1e23', '#61312a'])}
  ${wash('silk', ['#422126', '#893831', '#98432c', '#642826', '#4d2024', '#321e26'])}
  ${wash('shade', ['#1c1823d9', '#42192c12', '#ff852500', '#35122394'], true)}
  ${wash('paper', ['#bf582a', '#fba339', '#ffd87a', '#ffbe57', '#ae5423'], true)}
  ${wash('bronze', ['#612b1b', '#a54521', '#572317', '#b55725'])}
  <radialGradient id="flame">
    <stop stop-color="#fffbc9"/><stop offset=".36" stop-color="#fff0ab"/><stop offset="1" stop-color="#ffdf7700"/>
  </radialGradient>
  <clipPath id="arch"><path d="${opening}"/></clipPath>
  <filter id="ink" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".27 .18" numOctaves="3" seed="11" result="fibre"/>
    <feDisplacementMap in="SourceGraphic" in2="fibre" xChannelSelector="R" yChannelSelector="B" scale=".68"/>
    <feGaussianBlur stdDeviation=".62"/>
  </filter>
  <filter id="soft"><feGaussianBlur stdDeviation=".32"/></filter>`;

// Keep the irregular sweep of the tiles and the brass finial. The bells and the notches under the eaves
// have their own outlines, so the mist between them is the live mist of the valley.
const roof = `
  <clipPath id="roof"><path d="M127 114L129.5 113L130 136L133 137L132 140L130.3 140L130.5 153L133 154L132 157L130 157L131.5 172L138 173L137 177L132 180L132 197L136 201L142 202L141 207L132 212L132 216L140 222L144 223L143 238L152 238L152 242Q178 266 184 260L187 255L187 265Q205 273 220 262L222 257Q230 257 222 273L216 278L196 286L178 288L143 286L136 281L123 287L78 288L69 286L41 277L36 262Q36 257 41 256Q39 264 49 267L54 266L56 270Q70 268 76 265Q69 260 74 255L76 260L82 261Q96 255 107 241L106 238L116 238L116 228L113 223L120 222L124 216L124 210L115 206L116 202L121 201L125 196L124 179L119 176L119 173L125 172L126 157L124 156L125 153L126.5 153L126.5 140L124 139L124 136L126.5 136Z"/>
    <path d="M45.5 275L47 276L48 294L43.5 294Z M214.4 276L216 275L217 294L213 294Z"/></clipPath>
  <g transform="translate(128.4 148) scale(.91) translate(-128.4 -240)">
    <g clip-path="url(#roof)"><use href="#tower"/></g>
    <path d="M109 239L128 240L128 164M113 282Q134 279 137 269M41 270Q57 274 81 262M154 247Q184 275 216 266" fill="none" stroke="#fff4c3" stroke-width=".9" opacity=".78"/>
    <path d="M67 282Q83 277 111 246L109 252Q86 277 67 282M144 246Q150 262 175 280Q156 268 144 246" fill="#17262c" opacity=".55"/>
    ${repeat(14, i => `<path d="M${113 + 1.12 * i} 246Q${104 + i * 2} 263 ${79 + i * 3.1} 280" stroke="#c1d1cb" stroke-width=".75" opacity="${.27 + chance(i) * .4}" fill="none"/>`)}
  </g>`;

// Continue the eighth roof to the ninth storey's undisturbed eave. Its ridge stands in front of the rail.
const skirt = `
  <clipPath id="hip"><path d="M45 270Q66 262 74 242L130 243L181 241Q196 263 218 270L191 276L148 275L136 267L116 275L65 275Z"/></clipPath>
  <mask id="joinRoof"><path d="M36 237H226V277H184L160 267L110 261L67 278H36Z" fill="white" style="filter:blur(2px)"/></mask>
  <g clip-path="url(#hip)" mask="url(#joinRoof)">
    <use href="#tower" transform="translate(129 244) scale(.91 2.16) translate(-134 -327)"/>
    <path d="M72 243H183L196 255L133 251L66 254Z" fill="#0a1f2b" opacity=".26"/>
  </g>
  ${repeat(14, i => `<path d="M${80 + 3.5 * i} 245Q${79 + i * 3.53} 257 ${69 + i * 3.77} 275" stroke="#a8bdc2" stroke-width=".73" opacity="${.29 + chance(i, 5) * .37}" fill="none"/>`)}
  <path fill="#5e3923" d="M45 270Q67 261 76 242L80 244Q68 268 46 273Z M177 243L182 242Q198 262 217 268L216 271Q195 269 177 243Z"/>
  <path stroke="url(#gold)" fill="none" stroke-width="3.6" d="M40 268Q64 268 75 241 M180 241Q194 266 220 268 M132 239L136 269"/>
  <path stroke="#fff4bd" fill="none" stroke-width="1.3" d="M45 267Q67 263 74 240 M184 246Q196 263 216 265 M131 239L135 269"/>
  <path d="M41 269L51 266L47 271L41 271Z M213 266L220 270L214 270Z M130 243L135 249L131 246Z" fill="#dfa94e"/>`;

const wall = `
  <path d="M74 178H181L180 243L133 246L74 244Z" fill="#282425"/>
  <clipPath id="shutters"><path d="M132 185L180 180L180 239L132 241Z"/></clipPath>
  <g clip-path="url(#shutters)">
    <use href="#tower" transform="translate(131 184) scale(.96 1.47) translate(-137 -286)"/>
    <path fill="url(#side)" opacity=".38" d="M132 180H182V242H132Z"/>
    <path fill="#182630" opacity=".87" d="M150 240V204Q159 197 166 204V240Z"/>
    <path fill="#b69e66" opacity=".58" d="M147 202L157 199L167 201L164 204L158 202L150 205L149 237Z M155 211L156 229L155 234Z M160 217L161 206L161 232L160 234Z"/>
    <path stroke="#b0afa1" stroke-width="1.6" opacity=".52" d="M141 199V237M172 201V238M136 201V234"/>
  </g>
  <path fill="#4d311f" d="M75 185H132V243H75Z"/>
  <path fill="url(#beam)" d="M69 181H137L132 195L73 195Z"/>
  <path fill="url(#post)" d="M73 188L81 189L81 242H74Z M126 189H135L134 241H127Z"/>
  <path d="${opening}" fill="#582a1d" stroke="#5a351f" stroke-width="5"/>
  <path d="${opening}" fill="none" stroke="url(#gold)" stroke-width="2.6"/>
  <path d="M101 193L104 188L106 193L103 197Z M82 196L86 196L82 200Z M124 196L121 196L125 200Z" fill="#ffe295"/>
  <path fill="#251f1f" d="M66 185H185L182 193L178 194L177 189H141L136 194H130L125 191L84 191L80 194L74 194L71 190H68Z"/>
  ${repeat(9, i => `<path transform="translate(${71 + i * 13.3} 187)" fill="${i < 5 ? '#856b45' : '#36434a'}" d="M-4 0H4V3L2 4L1 8H-1L-2 4L-4 3Z"/>`)}
  <path d="M72 238L133 240L183 238L182 245L133 246L71 244Z" fill="#1b2528"/>
  <path d="M72 239L133 240L133 244L72 243Z" fill="url(#beam)"/>
  <path d="M132 240L182 238V242L132 244Z" fill="#4a453a"/>
  <path d="M70 241L70 234L132 235V245L130 243L130 237L73 236L73 241Z" fill="#c7b68f"/>
  <path d="M132 235L185 234V237L132 237Z" fill="#696c5a"/>
  ${repeat(11, i => `<path d="M${75 + i * 10.4} 241v-6l1-2 1 2v6Z" fill="${i < 6 ? '#f7e0ac' : '#787663'}"/>`)}
  <path d="M69 234L133 235L179 234" fill="none" stroke="#fff5c4" stroke-width=".85"/>
  <path d="M129 233L132 230L135 234L133 238L131 238Z M69 234L71 230L74 234L72 236Z" fill="url(#gold)"/>`;

/** A bent head comes out of the left jamb. The chin lifts before the shoulders. A loose lock
 * and the hairpin turn with the knot. The sleeve follows the wrist across the paper. */
function reader(i: number, grip: number) {
  const come = smooth(i / enters);
  const start = smooth((i - enters) / (turns - enters));
  const reach = smooth((i - turns) / (reaches - turns));
  const yank = smooth((i - reaches) / (drawn - reaches));
  const turn = start - reach;
  const flinch = Math.sin(Math.PI * start);
  const shoulder = -18 + 39 * come - 1.8 * start + 4.1 * reach - 9 * yank;
  const chin = shoulder + 3.2 - 4.5 * start + 2 * reach - flinch;
  const high = 22.5 - 5.2 * start - flinch * 2.2 + 1.4 * reach + 1.6 * yank;
  const hand = mix(shoulder + 9, grip, reach);
  const up = 38 - reach * 19 - 2 * Math.sin(reach * Math.PI) + 2 * yank;
  return `<g fill="url(#robe)" filter="url(#soft)">
    <path transform="translate(${shoulder} 0)" d="M-15 48Q-13 35 -10 ${33 - 5 * start}L-4 ${30 - 4 * start}L-3 ${high + 2}L2 ${high + 3}L2 ${30 - 4 * start}Q10 ${31 - 5 * start} 10 36L14 49Z"/>
    <g transform="translate(${chin} ${high}) rotate(${22 - 28 * start - 10 * flinch + 15 * reach - 22 * yank})" fill="#341f22">
      <path d="M-6 -2Q-5 -9 2 -6Q5.5 -5 5.3 -1.2L${7.3 - 1.5 * turn} .9L5.4 1.4L5.7 2.5L5 3L5.1 4.2Q4.9 5.6 ${3.8 - 1.5 * turn} 5.6L1.1 5.5L-.7 8L-3 4L-5 1Z"/>
      <path d="M-6 5Q-10 0 -6 -5Q-4 -8 1 -7Q5 -7 5.9 -4Q1 -3 -1 2L-3 4L-5 7Q-7 12 -10 14Q-5 6 -6 5"/>
      <path d="M-5 -6Q-9 -8 -6 -11Q-4 -14 -.5 -11.7Q2 -9 .2 -6.7Z M-11 -7L5 -10L3 -8.6Z"/>
      <path d="M-6 -7L.2 -8.2L-1 -7L-5 -6.5Z" fill="#b8753e"/>
      <path d="M-6 -3Q-6 6 -12 ${14 - 5 * flinch}Q-11 12 -12 16Q-6 8 -6 -1Z M-4 0Q-3 5 -8 10L-10 16L-6 12L-3 5Z"/>
    </g>
    <path fill="#854029" d="M${shoulder - 6} ${30 - 5 * start}l8 9 3 -9 -2 12Z"/>
    <path d="M${shoulder + 2} ${30 - 3 * start}Q${shoulder + 9} ${31 - 4 * reach} ${hand - 5} ${up + .8}L${hand} ${up + 4}Q${hand + 3} ${up + 15} ${hand - 5} ${up + 19}L${shoulder + 1} 40Z"/>
    <path transform="translate(${hand} ${up})" fill="#3b2323" d="M-6 2L-3 0L-2 -3L-.9 -4L-.7 -1L1 -4L3 -4L2 -2L4 -2L3.5 .7L1 2L-2 4L-5 6Z"/>
    <path transform="translate(${hand} ${up})" fill="#8b4427" d="M-6 1L.1 4L.8 10L-.9 5Z"/>
  </g>`;
}

/** Heavy vermilion silk. The hand draws the leading edge; the rings follow and the hem
 * swings past it. Each pleat opens independently and catches a little lamplight. */
function silk(i: number, grip: number) {
  const pull = smooth((i - reaches) / (drawn - reaches));
  const fall = smooth((i - drawn) / (falls - drawn));
  const lag = Math.sin(pull * Math.PI);
  const free = Math.sin(fall * Math.PI * 2) * (1 - fall);
  const head = grip + 2 * lag - 1.2;
  const tail = grip + 10 * lag - 4.8 * free + 2 * pull - 2.3 * fall - 1;
  const edge = (t: number, back = false) => {
    const shift = Math.sin(t * 17 + fall) * pull;
    const f = (p: number) => mix(p, 51, t);
    const topEdge = `${f(head) - shift} -3`;
    const pleat = `${f(grip - lag * 2) + shift} 9`;
    const mid = `${f(grip) + shift} 20`;
    const loose = `${f(grip + 6 * lag) + 2.4 * shift} 32`;
    const hem = `${f(tail) - shift} 45`;
    return back ? `L${hem}Q${loose} ${mid}Q${pleat} ${topEdge}` : `M${topEdge}Q${pleat} ${mid}Q${loose} ${hem}`;
  };
  const folds = [0, .13, .36, .46, .68, .83, 1];
  const cloth = `${edge(0)}H54V-3Z`;
  return `<path d="${cloth}" fill="#401c22"/>
    ${repeat(folds.length - 1, j => {
      const [a, b] = [folds[j], folds[j + 1]];
      const seam = mix(a, b, .22 + .09 * Math.sin(j * 9));
      const hems = mix(tail, 51, seam);
      return `<path fill="url(#silk)" d="${edge(a)}${edge(b, true)}Z"/>
      <path d="${edge(seam)}" stroke="#ffa34d" stroke-width="${.2 + .49 * pull}" opacity="${.26 + .13 * Math.cos(j)}" fill="none"/>
      <path d="M${hems} ${35 + Math.sin(17 * a) - lag * 2}q2 -3 2 -1l-1 1 -1 -2 2 -2" stroke="#ffbe62" opacity="${.62 * pull}" stroke-width=".62" fill="none"/>`;
    })}
    <path fill="url(#shade)" d="${cloth}"/>
    <path d="${edge(.01)}" stroke="#ffca67" stroke-width="1" fill="none"/>
    <path d="M${grip} 22Q${grip - 3 * lag} 27 ${grip + 2 * lag} 34l1 3 -2 -.4Z" stroke="#df9137" stroke-width=".66" fill="#a96432"/>`;
}

/** The lamp and the lit paper are the only things visible before the reader is noticed. */
function windowAt(i: number) {
  const grip = 41 - 41 * smooth((i - reaches) / (drawn - reaches));
  return `<g clip-path="url(#arch)"><g transform="translate(81 193)">
    <rect x="-2" y="-2" width="50" height="48" fill="url(#paper)"/>
    <ellipse cx="21" cy="23" rx="24" ry="28" fill="url(#flame)"/>
    <path fill="#b05025" opacity=".32" d="M0 13L7 8L7 44H0Z M40 11L36 10L36 43H40Z M0 37H46V39H0Z"/>
    <path stroke="#a55823" opacity=".47" fill="none" d="M0 15H5V9H10V4M45 15H40V9H35V4M3 15V35H9V42M42 15V35H36V42"/>
    ${reader(i, grip)}
    <path fill="url(#bronze)" d="M3 42L5 40Q8 39 8 35L7 34L8 33Q4 33 3 29Q8 31 14 29Q13 32 10 33L11 34L10 35Q10 39 12 39L14 42Z"/>
    <path fill="#ffdc65" d="M4 30L12 30L10 30.8H5Z M8 34H11L8 35Z M6 40L9 39L12 40Z"/>
    <path fill="#ff9b0c" d="M9 30Q4 29 8 23L8 20Q15 27 9 30"/>
    <path fill="#fffef1" d="M9 29.9Q6 29 9 24L8.4 21Q13 29 9 29.9"/>
    ${silk(i, grip)}
  </g></g>`;
}

const tile = path.resolve(import.meta.dirname, `../../src/ui/art/tiles/${FINEST_LEVEL}-${column}-${row}.avif`);
const tracing = await sharp(tile).extract({ left, top, width: side, height: 352 }).png().toBuffer();
const room = `<defs><image id="tower" width="${side}" height="352" href="data:image/png;base64,${tracing.toString('base64')}"/></defs>
  <g filter="url(#ink)">${wall}${windowAt(0)}${roof}${skirt}</g>`;
const poses = repeat(falls + 1, i => `<g filter="url(#ink)" transform="translate(${(i % columns) * cell - x} ${Math.floor(i / columns) * cell - y})">${windowAt(i)}</g>`);

await onPage('tooling/kit/page.html', async (page) => {
  async function keep(name: string, width: number, high: number, painting: string) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${high * scale}" viewBox="0 0 ${width} ${high}"><defs>${defs}</defs>${painting}</svg>`;
    await page.setContent(`<style>body{margin:0}</style>${svg}`);
    await page.locator('svg').screenshot({ omitBackground: true, path: path.join(MADE, 'tenth', `${name}.png`) });
  }
  await keep('tenth', side, height, room);
  await keep('tenth-curtain', columns * cell, columns * cell, poses);
}, { viewport: { width: 1600, height: 1600 } });
