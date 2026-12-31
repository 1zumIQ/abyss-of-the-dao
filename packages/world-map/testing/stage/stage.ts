/**
 * Shows a wonder of the map as a reader sees it who has pressed it, in the views through which the map's camera goes with it the first time, or from as close as a reader comes to a small one, straight from the package.
 *
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts look WONDER SECONDS ...   pictures of these moments
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts film WONDER FROM TO       a film of this stretch, with ffmpeg
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts play WONDER FROM TO       plays it and tells how smoothly
 *
 * WONDER is a name in SCENES. Seconds count from the first press or the start of a walk.
 * Use `map` with `at=` for a view without a press. See tooling/README.md for the timing of each gesture.
 * Set `1440x900x2` for its size in CSS pixels and how many pixels of the screen make one, `webgl` for the other graphics API, `changed` for
 * the land as the wonder has left it, or as all of them have if this one leaves none, `at=EAST,NORTH,SCALE` for a camera that stands still,
 * `hand=EAST,NORTH` for where the pointer rests and presses, if not in its middle, `drawn` for the sea of the Kun as
 * `tooling/kun/water/bake.ts` has drawn it, before it is packed, `en` for what a scene says in English instead of Chinese, and for `play` also `safari` for Safari's own engine.
 *
 * `way=SECOND:EAST,NORTH`, once for every spot on it, has the pointer come and go on over a wonder as a reader's does, and
 * shows it in the pictures. `again=SECOND` presses once more. So a whole visit is seen in one film: how the wonder answers
 * the pointer, its scene, and what a later press does to the land that it has left behind.
 * `hold=FROM-TO`, once for each time, holds what can be held from one second to another, instead of the visit that the stage knows for it.
 *
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts film army -2.5 32 at=-766,1545,2.2 way=-1.5:-1015,1430 way=0:-850,1560 way=26:-640,1600 again=27
 *
 * Everything goes to .daoyuan/world-map/stage. The frames of the last film stay there, for `tooling/kit/recording.py`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { MADE, onPage } from '../../tooling/kit/browser';
import { inSafari } from './safari';
import { SCENES, type Played, type Setting } from './setting';

const [task, wonder, ...words] = process.argv.slice(2);
const [SECOND, SIZE, PLACE, HAND, WAY, AGAIN, HOLD] = [/^(-?[\d.]+)$/, /^(\d+)x(\d+)x([\d.]+)$/, /^at=(-?[\d.]+),(-?[\d.]+),([\d.]+)$/, /^hand=(-?[\d.]+),(-?[\d.]+)$/, /^way=(-?[\d.]+):(-?[\d.]+),(-?[\d.]+)$/, /^again=([\d.]+)$/, /^hold=([\d.]+)-([\d.]+)$/];
const numbersOf = (pattern: RegExp, word: string) => pattern.exec(word)?.slice(1).map(Number) ?? [];
const numbersIn = (pattern: RegExp) => words.flatMap((word) => numbersOf(pattern, word));
const seconds = numbersIn(SECOND);
const [width = 1440, height = 900, ratio = 2] = numbersIn(SIZE);
const [east, north, scale] = numbersIn(PLACE);
const hand = numbersIn(HAND);
const way = words.flatMap((word) => WAY.test(word) ? [numbersOf(WAY, word)] : []).sort(([one], [other]) => one - other);
const again = numbersIn(AGAIN).sort((one, other) => one - other);
const holds = words.flatMap((word) => HOLD.test(word) ? [numbersOf(HOLD, word)] : []).sort(([one], [other]) => one - other);
const odd = words.find((word) => ![SECOND, SIZE, PLACE, HAND, WAY, AGAIN, HOLD, /^(webgl|safari|changed|drawn|en|zh)$/].some((pattern) => pattern.test(word)));
if (odd !== undefined) throw new Error(`There is nothing like ${odd}: a size is written as 1440x900x2, a place as at=846,-3470,2.4, a hand as hand=846,-3470, and what it does as way=1.5:846,-3470, again=27 and hold=0-4.5`);
if (wonder === 'map' && scale === undefined) throw new Error('A map without a press needs a view, such as at=-332,-2145,16.5');
if (!['look', 'film', 'play'].includes(task) || !SCENES.some((name) => name === wonder) || seconds.length < (task === 'look' ? 1 : 2)) {
  throw new Error(`It takes look, film or play, then ${SCENES.join(' or ')}, then seconds, two of them for a stretch`);
}
/** The pictures of the sea of the Kun that its program has drawn for a film. */
function drawnFor(film: string) {
  const folder = path.join(MADE, 'kun', film, 'sheets');
  return Object.fromEntries((existsSync(folder) ? readdirSync(folder) : []).map((file) => [Number.parseInt(file, 10), path.join(folder, file)]));
}
const setting = {
  wonder, changed: words.includes('changed'), width, height, ratio, webgl: words.includes('webgl'), lang: words.includes('en') ? 'en' : 'zh', ...(words.includes('drawn') ? { drawn: { 'kun-breach': drawnFor('breach'), 'kun-dive': drawnFor('dive') } } : {}), ...(scale === undefined ? {} : { view: { east, north, scale } }),
  ...(hand.length > 0 && { hand }), ...(way.length > 0 && { way }), again, ...(holds.length > 0 && { holds }),
} as Setting;
const PAGE = 'testing/stage/index.html';
const folder = path.join(MADE, 'stage');
mkdirSync(folder, { recursive: true });

const ascending = (values: readonly number[]) => [...values].sort((a, b) => a - b);
/** Opens the stage and does with it what is wanted. */
const onStage = <Result>(use: (page: Page) => Promise<Result>) => onPage(PAGE, async (page) => {
  await page.waitForFunction(() => document.title === 'ready');
  await page.evaluate((wanted) => window.stage.open(wanted), setting);
  return use(page);
}, { viewport: { width: width + 20, height: height + 20 } });
async function picture(page: Page, since: number, file: string) {
  const type = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
  const data = await page.evaluate(([at, kind]) => window.stage.show(at, kind), [since, type] as const);
  writeFileSync(file, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
}

async function look() {
  await onStage(async (page) => {
    for (const since of ascending(seconds)) {
      const file = path.join(folder, `${wonder}-${since.toFixed(2)}.png`);
      await picture(page, since, file);
      console.log(file);
    }
  });
}

async function film([from, to]: readonly number[]) {
  const [frames, pace] = [path.join(folder, 'frames'), 60];
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames);
  await onStage(async (page) => {
    for (let index = 0; from + index / pace <= to; index += 1) {
      await picture(page, from + index / pace, path.join(frames, `${String(index).padStart(5, '0')}.jpg`));
    }
  });
  const out = path.join(folder, `${wonder}.mp4`);
  const colours = 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv,format=yuv420p';
  const { status } = spawnSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-framerate', String(pace), '-i', path.join(frames, '%05d.jpg'), '-vf', colours,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-movflags', '+faststart', out,
  ], { stdio: 'inherit' });
  if (status !== 0) throw new Error('ffmpeg could not make the film');
  console.log(out);
}

async function play([from, to]: readonly number[]) {
  const played: readonly Played[] = words.includes('safari')
    ? await inSafari(PAGE, `await stage.open(${JSON.stringify(setting)}); return await stage.play(${from}, ${to});`, { width, height })
    : await onStage((page) => page.evaluate(([begin, end]) => window.stage.play(begin, end), [from, to] as const));
  const at = (values: readonly number[], share: number) => ascending(values)[Math.floor((values.length - 1) * share)].toFixed(1).padStart(6);
  console.log('second  frames   ms between them: usual, slow, worst   ms to paint: usual, worst   waiting for a film or picture');
  for (let second = Math.floor(from); second < to; second += 1) {
    const some = played.filter(({ since }) => Math.floor(since) === second);
    if (some.length === 0) continue;
    const [between, took] = [some.map(({ after }) => after), some.map((one) => one.took)];
    console.log(
      `${String(second).padStart(6)}  ${String(some.length).padStart(6)}             ${at(between, .5)}${at(between, .95)}${at(between, 1)}`
      + `               ${at(took, .5)}${at(took, 1)}   ${some.filter(({ waits }) => waits).length} frames`,
    );
  }
}

await { look, film, play }[task as 'look' | 'film' | 'play'](seconds);
