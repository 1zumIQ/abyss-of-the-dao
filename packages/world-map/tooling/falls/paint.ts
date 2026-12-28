/** The original drawing under the fall. All paths are in pixels of the published Kunlun tile. */
import path from 'node:path';
import { FINEST_LEVEL, WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';

const { tile, rock: [dx, dy, width, height] } = WONDERS.falls;
const [left, top] = [tile.x + dx, tile.y + dy];
const source = `../src/ui/art/tiles/${FINEST_LEVEL}-${tile.column}-${tile.row}.avif`;
const draw = (body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
  viewBox="${left} ${top} ${width} ${height}">${body}</svg>`));

// Above the spur the four threads run close. Below it the western thread fans out nearly to the pine.
const veil = await draw(`<path fill="white" d="M278 646L354 647L347 705L354 751L347 785L351 846L367 884
  L349 899L292 902L244 885L236 852L246 791L254 743L267 709Z"/>`).blur(5).png().toBuffer();

// A dark, wet bevel just where the curtain forks. A few planes catch the skylight through it.
const ledge = await draw(`
  <path fill="#142e40" opacity=".58" d="M254 810L265 762L270 748L285 737L293 738L304 728L311 731L315 740L329 736L335 742L337 770L328 756L322 802L314 782L313 754L303 767L299 758L283 801L285 766L270 780Z"/>
  <path fill="#618497" opacity=".59" d="M263 780L269 754L276 744L284 738L290 738L303 729L311 731L305 747L298 742L290 772L292 750L277 758L279 746Z M312 744L329 736L335 745L324 743L317 757Z"/>
  <path fill="#254459" d="M272 767L285 744L289 743L285 755L289 752L282 772L283 756Z M302 744L304 734L311 732L309 750L306 751L308 738Z"/>
  <path fill="#98b6bc" opacity=".66" d="M276 746L284 738L293 737L300 730L307 729L301 732L295 739L288 740L284 745L285 741Z M319 742L327 736L332 739L325 739Z M301 752L304 739L304 746Z"/>
  <path fill="#203948" opacity=".65" d="M260 754L263 775L272 748L283 742L271 757L269 775L265 779L260 799Z M317 769L327 743L326 761L321 757Z"/>
  <path fill="none" stroke="#b3d4d6" opacity=".55" stroke-width=".9" d="M269 755L275 746L280 744M292 739L300 732L304 730L308 730M324 739L328 737L331 739M284 750L281 756"/>
`).blur(.74).png().toBuffer();

// Continue the blue strata from the eastern buttress and let them sink into the same bank of mist.
const wall = await sharp(source).extract({ left: left + 222, top: top - 84, width, height })
  .linear([.66, .69, .71], [3, 14, 17]).composite([{ input: ledge }]).png().toBuffer();
const pool = await draw(`
  <linearGradient id="air" x2="0" y2="1">
    <stop stop-color="#b8d1e0" stop-opacity="0"/>
    <stop offset=".72" stop-color="#c5d9e6" stop-opacity=".47"/>
    <stop offset=".88" stop-color="#c7ddeb" stop-opacity=".68"/>
    <stop offset="1" stop-color="#90b8ce" stop-opacity=".74"/>
  </linearGradient>
  <path fill="url(#air)" d="M216 777H391V907H216Z"/>
  <path fill="#81b0c7" opacity=".6" d="M226 889L283 880L309 884L328 882L369 887L386 915H230Z"/>
  <path fill="#d0e7f3" opacity=".8" d="M244 883L277 885L319 883L304 886L271 887Z M300 890L327 888L335 890L318 889Z M306 893L341 894L352 898L329 895Z"/>
`).blur(1.1).png().toBuffer();

await sharp(wall).composite([{ input: pool }, { input: veil, blend: 'dest-in' }])
  .webp({ lossless: true }).toFile(path.join(process.argv[2], 'falls.webp'));
