/**
 * Shows a wonder of the map as a reader sees it who has pressed it, in the views through which the map's camera goes with it, straight from the package.
 *
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts look WONDER SECONDS ...   pictures of these moments
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts film WONDER FROM TO       a film of this stretch, with ffmpeg
 *     pnpm exec tsx packages/world-map/testing/stage/stage.ts play WONDER FROM TO       plays it and tells how smoothly
 *
 * WONDER is a name in SCENES. Seconds count from the first press or the start of a walk.
 * Use `map` with `at=` for a view without a press. See tooling/README.md for the timing of each gesture.
 * Set `1440x900x2` for its size in CSS pixels and how many pixels of the screen make one, `webgl` for the other graphics API, `changed` for
 * the land as the deer has left it, `at=EAST,NORTH,SCALE` for a camera that stands still, `drawn` for the sea of the Kun as
 * `tooling/kun/water/bake.ts` has drawn it, before it is packed, and for `play` also `safari` for Safari's own engine.
 * Everything goes to .daoyuan/world-map/stage.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { MADE, onPage } from '../../tooling/kit/browser';
import { inSafari } from './safari';
import { SCENES, type Played, type Setting } from './setting';

const [task, wonder, ...words] = process.argv.slice(2);
const [SECOND, SIZE, PLACE] = [/^(-?[\d.]+)$/, /^(\d+)x(\d+)x([\d.]+)$/, /^at=(-?[\d.]+),(-?[\d.]+),([\d.]+)$/];
const numbersIn = (pattern: RegExp) => words.flatMap((word) => pattern.exec(word)?.slice(1).map(Number) ?? []);
const seconds = numbersIn(SECOND);
const [width = 1440, height = 900, ratio = 2] = numbersIn(SIZE);
const [east, north, scale] = numbersIn(PLACE);
const odd = words.find((word) => ![SECOND, SIZE, PLACE, /^(webgl|safari|changed|drawn)$/].some((pattern) => pattern.test(word)));
if (odd !== undefined) throw new Error(`There is nothing like ${odd}: a size is written as 1440x900x2 and a place as at=846,-3470,2.4`);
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
  wonder, land: words.includes('changed') ? 'changed' : 'untouched', width, height, ratio, webgl: words.includes('webgl'), ...(words.includes('drawn') ? { drawn: { 'kun-breach': drawnFor('breach'), 'kun-dive': drawnFor('dive') } } : {}), ...(scale === undefined ? {} : { view: { east, north, scale } }),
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
  rmSync(frames, { recursive: true });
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
