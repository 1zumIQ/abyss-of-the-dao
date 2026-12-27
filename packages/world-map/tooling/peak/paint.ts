/** The tracings, continuation behind the little cliff, and drawings of its four feet. */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { clamp, FINEST_LEVEL, mix, PEAK, smooth } from '@daoyuan/world-map/ui/tooling';
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import { MADE } from '../kit/browser';

const { column, row, clearing: [left, top, width, height] } = PEAK;
const tile = (x: number, y: number) => sharp(`../src/ui/art/tiles/${FINEST_LEVEL}-${x}-${y}.avif`);
type Box = typeof PEAK.clearing;
const draw = ([x, y, w, h]: Box, ink: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${ink}</svg>`));
const byte = (n: number) => clamp(Math.round(n), 0, 255);
const layers: OverlayOptions[] = [];
const lay = async ([x, y]: Box, paint: Sharp) => {
  layers.push({ input: await paint.png().toBuffer(), left: x, top: y });
};

// Keep the cleft on the right. Where the saddle splits, continue the far wall down into the mist.
const hollow = await draw(PEAK.clearing, `
  <path fill="white" d="M109 374L117 296L205 260L266 267L292 225L310 167L385 133L458 161L486 204
    L474 247L522 284L548 376L522 461L388 539L277 530L178 484Z"/>`).blur(16).raw().toBuffer();
const air = await tile(column - 1, row + 1).extract({ left: 411, top: 216, width, height }).removeAlpha().raw().toBuffer();
const ground = Buffer.alloc(width * height * 4);
const stone = await tile(column, row).extract({ left, top, width, height }).ensureAlpha().raw().toBuffer();
const tracing = await draw(PEAK.clearing, `
  <path fill="white" d="M172 421L184 399L205 378L229 366L247 350L266 339L293 314L307 291L326 275L321 259
    L337 233L321 233L324 206L350 202L350 182L392 169L443 191L440 204L469 210L464 240L438 241L433 256
    L450 255L455 278L476 291L474 301L494 316L496 338L509 355L511 384L501 396L496 414L482 421L470 436
    L446 431L438 439L414 435L404 443L384 447L369 443L354 453L322 446L306 451L292 442L265 445L237 430
    L213 442L198 423L179 434Z"/>
  <path fill="white" d="M204 383L211 339L147 359L152 333L193 312L203 286L243 287L254 298L280 289L302 311
    L274 341L229 335L222 378Z"/>`).blur(3.6).raw().toBuffer();

// Continue the two slim trunks through the haze and a broken vein of silver down the western face.
const ledges = await draw(PEAK.clearing, `
  <path fill="none" stroke="#304b4b" stroke-width="3.8" opacity=".7" d="M385 267Q396 247 388 231L377 221M391 246L398 219L386 213M410 256L416 230L433 230M400 220L395 191M214 373L222 322L243 319"/>
  <path fill="none" stroke="#c1c184" stroke-width="3" opacity=".52" d="M374 190L389 182L400 184M354 216L343 220L335 225M426 214L437 212M215 301L228 295"/>
  <path fill="#1b3543" opacity=".44" d="M189 435L236 417L257 430L275 425L308 438L327 427L349 441L373 432L379 404L385 425L426 413L447 419L477 397L484 387L496 400L511 384L521 481H185Z"/>
  <path fill="#254452" opacity=".56" d="M267 441L295 394L285 431L314 419L319 390L327 379L319 434L290 448Z M425 429L443 381L436 419L453 410L471 371L468 411L456 438Z"/>
  <path fill="#729096" opacity=".58" d="M186 410L236 371L210 390L204 405L194 408Z M234 423L285 372L257 409L243 415L237 433Z M324 435L347 401L337 425L349 417L338 437Z M382 449L398 413L409 406L401 420Z M475 419L483 385L491 375Z"/>
  <path fill="none" stroke="#abb8a5" stroke-width="2.6" opacity=".52" d="M225 404L246 387L259 384L279 365M269 420L288 407L298 387M331 442L338 432M423 421L426 410L435 401M452 276L461 294L466 295"/>
`).blur(2.2).raw().toBuffer();

for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
  const j = (y - top) * width + x - left;
  const i = j * 4;
  // Let the sky through between needles. The little pine on the left is already farther away.
  const blue = x < 300 ? 181 : 184 + 24 * smooth((242 - y) / 46);
  const pine = clamp(Math.max((blue - stone[i + 2]) / 99, (blue - 33 - stone[i]) / 100));
  const branches = x < 300 ? smooth((410 - .5 * (x - 130) - y) / 24) : smooth((281 - y) / 24);
  const edge = smooth((x - 138) / 84) * smooth((y - 168) / 12);
  stone[i + 3] = byte(tracing[i + 3] * mix(1, Math.max(pine, ledges[i + 3] / 255), branches) * edge);
  const foot = smooth((y - 341) / 103);
  const high = smooth((376 - y) / 245);
  for (let c = 0; c < 3; c++) {
    ground[i + c] = byte(air[3 * j + c] * .71 + 45 + high * 22);
    // Remove the light already mixed into a soft edge. It can pass in front of a much darker cliff.
    const ink = mix(stone[i + c], [78, 101, 99][c], branches * (1 - smooth((pine - .42) / .52)));
    stone[i + c] = byte(mix(ink * (1 - foot * .26) + c * 3 * foot, ledges[i + c], ledges[i + 3] / 255));
  }
  ground[i + 3] = byte(hollow[i + 3] * 1.45 * smooth(Math.min(x - left, y - top, left + width - x, top + height - y) / 36));
}

const raw = { width, height, channels: 4 } as const;
await lay(PEAK.valley, sharp(ground, { raw }));
await lay(PEAK.rock, sharp(stone, { raw }));

// Two different rolls of the same cloud sea. Its thin leading edge crosses the legs before it covers the crown.
async function cloud(box: Box, from: number, down: number, line: string, softness: number) {
  const [, , w, h] = box;
  const mask = await draw([0, 0, w, h], `<path fill="white" d="${line}"/>`).blur(softness).png().toBuffer();
  await lay(box, tile(column, row + 1).extract({ left: from, top: down, width: w, height: h }).composite([{ input: mask, blend: 'dest-in' }]));
}
await cloud(PEAK.bank, 393, 130, 'M48 162Q67 74 175 97Q232 66 297 73Q347 39 374 70Q421 59 442 100Q501 94 550 64L585 147L545 283L375 308L212 288L86 299Z', 22);
await cloud(PEAK.wisp, 460, 226, 'M30 91Q122 94 138 61Q221 25 231 58Q288 54 344 34L312 92Q198 142 94 134Z', 12);
await lay(PEAK.shade, draw([0, 0, 384, 160], '<ellipse cx="192" cy="80" rx="131" ry="23" fill="#1c394a" opacity=".49"/>').blur(17));

// Slabs in the shade have blue edges. The light reaches the projecting toes and the moss on the knees.
for (const [i, [x]] of PEAK.hips.entries()) {
  const [u, v, w, h] = PEAK.leg;
  const near = i >= 2;
  const reverse = x > PEAK.root[0];
  const leg = draw([0, 0, w, h], `
    <g transform="${reverse ? 'translate(96 0) scale(-1 1)' : ''}">
      <path fill="#243d49" d="M23 17L72 16L75 50L63 80L66 102Q81 125 66 132L51 132L47 137L34 136L28 133L19 133Q7 128 14 114L27 100L30 84L21 65Z"/>
      <path fill="#48636c" d="M26 40L70 35L55 63L57 78L46 100L59 110L50 122L20 131Q8 120 28 103L33 81L23 64Z"/>
      <path fill="#6b8383" d="M23 58L40 46L57 48L31 69L32 76Z M28 105L42 70L52 68L42 87L42 100L35 104L31 115L14 125L15 117Z"/>
      <path fill="#304e59" d="M39 100L52 82L47 98L57 103L60 95L65 115L47 107Z M21 131L32 115L47 109L35 118L34 132Z M46 133L51 114L61 111L65 123L59 130Z"/>
      <path fill="#8a998c" d="M14 121L21 113L30 111L21 118L19 127L14 126Z M29 129L35 119L43 117L36 124L36 132Z M49 128L53 118L61 118L55 122L55 127Z"/>
      <path fill="#354c53" opacity=".85" d="M45 49L24 68L35 64L37 70L47 53L52 57L40 73L37 88L51 71L57 79L53 84L56 94L63 72L68 59L55 49Z"/>
      <path fill="#899361" opacity=".77" d="M21 57L26 46L33 46L37 42L49 44L46 51L38 53L36 58L31 56L28 65Z"/>
      <path fill="none" stroke="#c4c4a5" opacity="${reverse ? .43 : .86}" stroke-width="2.1" d="M23 54L28 48L34 47M33 92L38 80M15 120L22 114L26 114M33 123L39 119"/>
    </g>
    <path fill="#a4b6ad" opacity=".6" d="M23 63L29 47L36 46L32 55L30 68L37 61L34 70L29 79Z M36 101L38 89L47 82Z"/>
    <path fill="#8da9ba" opacity="${near ? .1 : .36}" d="M26 23H70L63 75L65 109L59 130L27 130L32 110L29 70Z"/>
  `).blur(1.9);
  await lay([u + i * w, v, w, h], leg);
}

const folder = path.join(MADE, 'peak');
mkdirSync(folder, { recursive: true });
const sheet = sharp({ create: { width: 2 * width, height: PEAK.leg[1] + PEAK.leg[3], channels: 4, background: '#00000000' } })
  .composite(layers);
await sheet.clone().png().toFile(path.join(folder, 'peak.png'));
await sheet.avif({ quality: 78, effort: 5, chromaSubsampling: '4:4:4' }).toFile(path.join(process.argv[2], 'peak.avif'));
