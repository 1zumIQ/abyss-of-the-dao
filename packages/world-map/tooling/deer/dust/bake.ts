/**
 * Lays dust over the frames of a film of the deer.
 *
 *     pnpm exec tsx packages/world-map/tooling/deer/dust/bake.ts rise|lie|wake [SECOND ...]
 *
 * After `frames.py` and `dust.py`. Writes `film.mkv` beside those frames, without loss and with how much each pixel covers.
 * With some seconds only those, as bytes into `look.rgba8`, for `look.py`.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MADE, onPage } from '../../browser';
import { FRAMES_A_SECOND, type Plan } from './plan';

const [film, ...seconds] = process.argv.slice(2);
const folder = path.join(MADE, 'deer/made', film);
const plan = JSON.parse(readFileSync(path.join(folder, 'dust.json'), 'utf8')) as Plan;
const [width, height] = plan.size;
const frames = seconds.map((second) => Math.round(Number(second) * FRAMES_A_SECOND));

/** So much of the deer may be behind dust at most. It hides seams and never the deer. */
const HIDES = 0.30;
const hides: number[] = [];

/** Has every finished picture taken, in their order. */
async function baked(take: (picture: Buffer) => Promise<void> | void) {
  await onPage('tooling/deer/dust/index.html', async (page) => {
    await page.exposeFunction('take', (picture: string, hidden: number) => {
      hides.push(hidden);
      return take(Buffer.from(picture, 'base64'));
    });
    await page.evaluate(async ([clouds, place, only]) => { await (await import(clouds) as typeof import('./clouds')).bake(place, only); }, ['/tooling/deer/dust/clouds.ts', `/@fs${folder}`, frames] as const);
  });
}

const begun = Date.now();
if (seconds.length > 0) {
  const pictures: Buffer[] = [];
  await baked((picture) => { pictures.push(picture); });
  writeFileSync(path.join(folder, 'look.rgba8'), Buffer.concat(pictures));
} else {
  const encoder = spawn('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(FRAMES_A_SECOND), '-i', '-',
    '-c:v', 'ffv1', '-level', '3', '-pix_fmt', 'bgra', path.join(folder, 'film.mkv'),
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  await baked(async (picture) => { if (!encoder.stdin.write(picture)) await once(encoder.stdin, 'drain'); });
  encoder.stdin.end();
  const [status] = await once(encoder, 'close') as [number];
  if (status !== 0) throw new Error('ffmpeg could not write the film');
}
const most = Math.max(...hides);
const when = (frames[hides.indexOf(most)] ?? hides.indexOf(most)) / FRAMES_A_SECOND;
console.log(`it hides ${Math.round(most * 100)} % of the deer at most, after ${when.toFixed(1)} seconds`);
if (most > HIDES) throw new Error('The dust hides too much of the deer');
console.log(`${film}: dust for ${frames.length || plan.frames} frames in ${Math.round((Date.now() - begun) / 1000)} seconds`);
