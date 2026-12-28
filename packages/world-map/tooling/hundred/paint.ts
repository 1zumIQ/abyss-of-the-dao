/** The hundredth storey. The light falls on the left face, as on every storey below. */
import path from 'node:path';
import { chance, clamp, FINEST_LEVEL, HUNDRED_TIME, hundredStrokes, mix, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';
import { MADE, onPage } from '../kit/browser';

const { side } = WONDERS.hundred;
const [folder, pixels] = [path.join(MADE, 'hundred'), 2 * side];
const tile = (name: string) => sharp(path.resolve(import.meta.dirname, `../../src/ui/art/tiles/${FINEST_LEVEL}-${name}.avif`));
const tower = await tile('56-29').extract({ left: 540, top: 0, width: 260, height: 420 }).png().toBuffer();
const repeat = (count: number, paint: (i: number) => string) => Array.from({ length: count }, (_, i) => paint(i)).join('');
const wash = (name: string, colours: string[], down = false) => `<linearGradient id="${name}" x2="${down ? 0 : 1}" y2="${down ? 1 : 0}">
  ${colours.map((colour, i) => `<stop offset="${i / (colours.length - 1)}" stop-color="${colour}"/>`).join('')}
</linearGradient>`;
const arch = 'M103 224L104 183Q104 173 113 170L123 164Q138 170 140 181L141 222Z';
const sideArch = 'M178 222L179 182Q180 174 190 168Q201 175 202 184L203 227Z';
const defs = `
  <image id="tower" width="260" height="420" href="data:image/png;base64,${tower.toString('base64')}"/>
  ${wash('ice', ['#6086d2', '#ecf6ff', '#ffffff', '#c4daff', '#5373c4', '#263f96'])}
  ${wash('beam', ['#3652a3', '#8aaff2', '#e4f4ff', '#5986dc', '#294280'], true)}
  ${wash('porch', ['#4a62ab', '#a7c8ff', '#e7f1ff', '#91aeee', '#324785', '#526dbb', '#253677'])}
  ${wash('night', ['#142a64', '#254488', '#527aca', '#a1c7fd'], true)}
  ${wash('snow', ['#b1d7ff', '#ffffff', '#effbff', '#b0caff', '#577ccc', '#95aff1', '#e5faff'])}
  <radialGradient id="lit"><stop stop-color="#c3c3c3"/><stop offset=".5" stop-color="#888"/><stop offset="1" stop-color="#353535"/></radialGradient>
  <filter id="ink" color-interpolation-filters="sRGB" x="-10%" y="-10%" width="120%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency=".16 .29" numOctaves="3" seed="28" result="paper"/>
    <feDisplacementMap in="SourceGraphic" in2="paper" xChannelSelector="R" yChannelSelector="B" scale="1.85"/>
    <feGaussianBlur stdDeviation=".51"/>
  </filter>
  <clipPath id="wall"><path d="M79 150L161 137L243 151L241 233L160 228L80 234Z"/></clipPath>
  <clipPath id="roof"><path d="M139 90L182 90Q192 121 238 135Q248 139 255 128L253 140Q280 147 296 125Q290 151 259 156L224 157L166 147L156 148L85 159L58 155Q33 151 23 127Q38 146 69 142L65 129Q72 138 87 134Q128 121 139 90Z"/></clipPath>`;

// The little cusps and uneven blue tile runs come from the cap of the tower itself.
const roof = `
  <g clip-path="url(#roof)">
    <use href="#tower" transform="translate(161 92) scale(2.76 2.44) translate(-131 -60)"/>
    <path d="M160 91L164 144Q219 158 259 153L247 136Q186 119 178 90Z" fill="#3a50a6" opacity=".38"/>
    ${repeat(27, i => {
      const u = (i - 13) / 13;
      const x = 160 + 105 * u;
      return `<path fill="none" d="M${160 + 22 * u} 94Q${160 + 39 * u} 129 ${x} ${143 + Math.abs(u) * 11}" stroke="${i % 4 === 1 ? '#354da3' : '#ecf9ff'}" stroke-width="${.9 + chance(i) * 1.7}" opacity="${.22 + .5 * chance(i, 7)}"/>`;
    })}
    <path fill="#293d84" opacity=".6" d="M47 149Q82 161 161 138Q241 159 276 148L257 162H51Z"/>
    <path fill="url(#snow)" d="M68 141Q118 128 138 94Q128 125 83 145L47 148Z M181 94Q205 132 254 140L232 141Q194 124 181 94Z M157 92L163 94L165 142L157 143Z"/>
  </g>
  <path fill="url(#beam)" d="M43 145Q77 164 162 137Q237 161 282 144L253 161Q220 163 162 148L78 163Z"/>
  ${repeat(19, i => {
    const x = 70 + 10 * i;
    return `<g transform="translate(${x} ${144 + Math.abs(160 - x) * .15})">
      <path d="M-6 -1L5 -1L3 4L1 5L1 9H-2L-3 4Z" fill="${i < 10 ? '#88a7e7' : '#384c98'}" stroke="#c0d3f4" stroke-width=".64"/>
      <path d="M-5 1H4L1 3H-3Z M-3 6L2 5L0 8Z" fill="#f7ffff" opacity="${.37 + .54 * chance(i, 9)}"/>
    </g>`;
  })}
  <path fill="url(#snow)" d="M21 124Q40 148 76 147Q121 147 162 134Q207 148 253 147Q284 147 297 121Q292 151 263 155Q219 157 162 141Q104 158 65 154Q31 152 21 124Z"/>
  <path fill="none" stroke="white" stroke-width="1.75" d="M22 125Q42 160 114 144M161 135Q265 164 290 134M70 140Q116 130 139 94"/>
  ${repeat(53, i => {
    const x = 37 + i * 4.7;
    const edge = Math.abs(161 - x);
    const y = 139 + edge * .14 - Math.max(0, edge - 86) ** 2 * .008;
    return `<path transform="translate(${x} ${y})" d="M-1 0L0 -4L2 -1L1 2Z" fill="${i % 3 ? '#f2fbff' : '#6d8acf'}" opacity="${.3 + chance(i, 9) * .56}"/>`;
  })}
  <path fill="#d6eaff" d="M69 142Q61 135 63 125Q66 135 83 137L95 133L77 145Z M240 137Q255 136 257 124Q257 138 249 142Z M148 137L155 133L161 123L165 133L175 139L161 137L151 141Z"/>
  <path d="M132 99L134 92L160 88L186 92L188 98L161 95Z" fill="url(#ice)"/>
  ${[45, 275].map((x, i) => `<g transform="translate(${x} ${i ? 149 : 148})">
    <path stroke="#e0faff" fill="none" stroke-width="1.1" d="M0 0V26M-4 4Q-3 14 0 15"/>
    <path fill="url(#ice)" d="M-1 8L-5 3L-4 10L0 12L5 9L1 8Z M0 19L4 24L0 31L-3 24Z M0 29L1 39L-1 43Z"/>
  </g>`).join('')}`;

// Four exposed rings on the old needle. The small one has only two and a pearl.
const crown = `
  <path d="M159 25L162 25L162 57L167 63L164 67L166 79L181 91L159 94L138 91L154 80L157 66L153 62L158 56Z" fill="url(#ice)"/>
  <path stroke="white" stroke-width="1.65" d="M159 24V56L154 63M157 72L150 84L139 90" fill="none"/>
  <path fill="#effbff" d="M160 21L163 25L160 31L157 26Z M160 44L166 51L160 56L154 51Z"/>
  ${[63, 79].map((y, i) => `<g transform="translate(160 ${y}) scale(${1 + .42 * i})">
    <path d="M-13 -1L-4 -3L0 -7L4 -3L13 -1L7 3L-7 3Z" fill="url(#beam)"/>
    <path d="M-14 -1L0 -5L0 -1L11 0L-5 .5Z" fill="white"/>
  </g>`).join('')}`;

// Let the arches, piers and the darker side passage show between the new posts.
const inside = `
  <g clip-path="url(#wall)">
    <use href="#tower" transform="translate(160 153) scale(1.6 2.15) translate(-133 -360)"/>
    <path fill="url(#porch)" opacity=".26" d="M78 140H249V237H78Z"/>
    <path fill="#233884" opacity=".4" d="M162 144L246 148L241 234L161 226Z"/>
    <path fill="url(#night)" stroke="#425baf" stroke-width="9" d="${arch} ${sideArch}"/>
    <path fill="none" stroke="#e8f6ff" stroke-width="4" d="${arch}"/>
    <path fill="none" stroke="#bbddfe" stroke-width="2.8" d="${sideArch}"/>
    <path fill="none" stroke="#8caddf" stroke-width="1.75" d="M108 221V183Q109 175 123 168Q137 174 136 186L136 221M182 222L182 183Q182 177 190 173Q198 177 199 186V222"/>
    <path fill="none" stroke="#eafaff" stroke-width="1.5" d="M99 175L113 168L123 158L130 165L143 173M177 176L190 164L205 178"/>
    ${[84, 97, 147, 162, 174, 209, 225, 237].map((x, i) => `<g transform="translate(${x} ${Math.abs(160 - x) * .145})" opacity="${i > 3 ? .63 : 1}">
      <path d="M-4 149H4L5 224H-6Z" fill="url(#ice)"/>
      <path fill="url(#beam)" d="M-7 152H7L3 159H-4Z M-4 202L-6 209L6 209L4 202Z"/>
      <path stroke="#f1fcff" stroke-width="1.3" d="M-2 160L-3 202"/>
    </g>`).join('')}
    <path fill="#192c6d" opacity=".47" d="M77 147L162 136L246 151L244 178L171 158L158 166L143 158L77 176Z"/>
    <path fill="none" stroke="#98c3fa" stroke-width="1.1" d="M113 216V180L119 174L123 178L127 174L132 179V215M186 219V184L190 180L195 185V218"/>
    <path fill="#142454" opacity=".56" d="M210 229V183L217 176L223 184V230Z M85 228V182L91 176L95 182V228Z"/>
    <path fill="#c4e0ff" d="M184 182L191 167L196 177L190 174Z M187 211L190 200L192 211Z M131 213L134 206L135 214Z M140 172L143 201L145 182Z"/>
    <path d="M123 166L123 188M123 199V211" stroke="#92b0d5" stroke-width="1.1"/>
    <path fill="#283e76" stroke="#a0c3fb" stroke-width="1.1" d="M114 188L123 181L132 188L131 201L123 205L115 201Z"/>
    <path fill="#0a214e" d="M112 188L122 182L123 178L126 183L135 188L131 189H114Z M115 200L131 201L124 204L122 208L120 204Z"/>
    <path fill="none" stroke="#e1f9ff" stroke-width="1" d="M113 188L124 185L132 188M119 188L120 201M127 188L126 201"/>
  </g>`;

const balcony = `
  <path fill="url(#porch)" d="M64 233L160 221L260 232L246 245L200 258L176 265L167 276L160 287L151 274L143 265L102 256L72 243Z"/>
  <path fill="#354e99" opacity=".8" d="M161 225L258 234L232 249L175 265L160 286Z"/>
  <path fill="url(#beam)" d="M69 235Q126 237 160 223Q212 238 251 233L240 247L161 239L88 249Z"/>
  <path d="M83 247Q121 251 161 239Q204 252 241 247Q216 257 161 244Q119 258 83 247Z M115 259L160 254L209 258L160 259Z M139 264L160 261L182 265Z" fill="url(#snow)"/>
  ${repeat(11, i => {
    const x = i * 12 - 60;
    return `<g transform="translate(${160 + x} ${245 + Math.abs(x) * .105}) skewX(${-x * .64})">
      <path fill="url(#beam)" d="M-7 0L-3 5L-1 8L3 6L6 -1L0 2Z"/>
      <path stroke="#d2eaff" stroke-width=".98" fill="none" d="M-6 1L0 5L4 1"/>
    </g>`;
  })}
  <path d="M156 242L160 249L165 242L167 253L160 259L153 251Z M132 259L148 263L141 265Z M186 257L177 265L171 261Z" fill="url(#ice)"/>
  <path fill="url(#ice)" d="M148 268L160 264L173 268L166 273L161 280L155 273Z M157 278L163 278L160 289Z"/>
  <path d="M48 221Q63 239 160 222Q248 238 271 221Q256 246 160 230Q65 247 48 221Z" fill="url(#snow)"/>
  <path d="M48 221Q63 239 160 222Q248 238 271 221" stroke="white" fill="none" stroke-width="2.1"/>
  ${repeat(17, i => {
    const x = 160 + (i - 8) * 11.6;
    const y = 222 + Math.abs(i - 8) * 1.16;
    const size = i % 4 === 0 ? 1.21 : .76;
    return `<path transform="translate(${x} ${y}) scale(${size})" fill="url(#ice)" d="M-2 2L-1 -9L-3 -11L0 -16L3 -11L2 -9L3 2Z"/>`;
  })}
  <path d="M66 220L160 210L253 221L253 224L160 213L66 223Z" fill="url(#snow)"/>
  <path fill="none" stroke="#f5fdff" stroke-width="1.3" d="M66 220L160 210L253 221M93 247L160 240M146 265L160 263"/>
  <path fill="white" d="M160 201L164 209L161 226L157 223L157 212Z M70 217L65 225L66 213Z M123 225L133 222L132 226L110 229Z"/>`;

// This is light, not pigment. The glass is brightest. The posts, the stair and the inner face of the rail take less.
const lamp = `<path fill="url(#lit)" d="${arch}"/>
  <path fill="#222" d="${sideArch}"/>
  <path fill="black" opacity=".73" d="M104 214L139 210V213L104 217Z M112 214L114 214L114 222H112Z M123 211L126 211V221L123 221Z M135 210L137 210L137 222L135 222Z"/>
  <path fill="none" stroke="#484848" stroke-width="2.3" d="M100 219L101 181Q101 171 122 162Q141 170 143 181V221M95 226L160 218M98 233L153 226"/>
  <path fill="#222" d="M82 162L160 153L153 162L89 168Z M147 170H151L153 215H146Z"/>
  <path fill="none" stroke="#171717" stroke-width="1.75" d="M113 216V180L119 174L123 178L127 174L132 179V215M123 167V185M123 203V211"/>
  <path fill="#151515" d="M111 188L121 182L123 178L125 182L135 188Z M113 200L133 200L123 206Z"/>
  <path fill="white" d="M114 189L123 187L132 189L130 200L116 200Z"/>
  <path stroke="#9f9f9f" stroke-width="1" d="M119 188L120 201M127 188L126 201"/>`;

// Distance to the nearest wet brush hair gives its falloff. Red records when the star touches it,
// green how much silver it leaves, blue how much light the lamp can throw onto this spot.
async function paint() {
  await onPage('tooling/kit/page.html', async (page) => {
    await page.setContent(`<style>body{margin:0}</style>
      <svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels * 2}" viewBox="0 0 ${side} ${2 * side}">
        <defs>${defs}</defs>
        <g filter="url(#ink)">${inside}${balcony}${roof}${crown}</g>
        <g transform="translate(0 ${side})" filter="url(#ink)">${lamp}</g>
      </svg>`);
    await page.locator('svg').screenshot({ omitBackground: true, path: path.join(folder, 'drawing.png') });
  }, { viewport: { width: pixels, height: pixels * 2 } });
  const { data, info } = await sharp(path.join(folder, 'drawing.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const distance = new Float32Array(pixels * pixels).fill(Infinity);
  for (const { from, to, line } of Object.values(hundredStrokes())) {
    for (const [i, { x, y, along }] of line.slice(1).entries()) {
      const start = line[i];
      const dx = x - start.x;
      const dy = y - start.y;
      for (let row = Math.max(0, Math.floor(y * 2) - 80); row < Math.min(y * 2 + 80, pixels); row++) {
        for (let col = Math.max(0, Math.floor(x * 2) - 80); col < Math.min(x * 2 + 80, pixels); col++) {
          const u = (col + .5) / 2 - start.x;
          const v = (row + .5) / 2 - start.y;
          const part = clamp((u * dx + v * dy) / (dx * dx + dy * dy));
          const d = (u - part * dx) ** 2 + (v - part * dy) ** 2;
          const index = row * pixels + col;
          if (d >= distance[index]) continue;
          distance[index] = d;
          const when = mix(from, to, mix(start.along, along, part));
          data[(pixels * pixels + index) * 4] = Math.round(255 * when / HUNDRED_TIME.crown);
        }
      }
    }
  }
  for (const [i, d] of distance.entries()) {
    const offset = (pixels * pixels + i) * 4;
    data[offset + 1] = Math.round(255 * (.71 * Math.exp(-d / 6) + .29 * Math.exp(-d / 132)));
    data[offset + 2] = Math.round(data[offset + 2] * data[offset + 3] / 255);
    data[offset + 3] = 255;
  }
  // The blue channel below the last stream of sand in the galaxy of 无垠沙海镜像.
  const field = await tile('41-64').extract({ left: 0, top: 528, width: 768, height: 384 })
    .resize(pixels).extractChannel('blue').linear(1.35, -118).png().toBuffer();
  await sharp(data, { raw: info }).extend({ bottom: pixels / 2 }).composite([{ input: field, left: 0, top: 2 * pixels }])
    .png().toFile(path.join(folder, 'hundred.png'));
}

await paint();
