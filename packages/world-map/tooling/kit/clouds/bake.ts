/**
 * Lays dust or snow over the frames of a film.
 *
 *     pnpm exec tsx kit/clouds/bake.ts WONDER FILM [SECOND ...]
 *
 * What is drawn without them lies in the folder of the film, among all that the programs of its wonder have made, and so does the plan for them:
 *
 *     body.rgba8   the pictures one after the other: colours times cover and cover, as bytes
 *     lines.f16    where they lie before it and where behind. Of what is seen the ground line on the canvas, as a share of `lines` and below 0 where that is no part of the body, and how much of it the map hides. Of what the map has there that hides them the ground line and how much there is.
 *     clouds.json  the plan (`Plan` in `plan.ts`)
 *
 * Writes `film.mkv` beside those, without loss and with how much each pixel covers. With some seconds only those, as bytes into `look.rgba8`.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { FRAMES_A_SECOND } from '@daoyuan/world-map/ui/tooling';
import { MADE, onGpu } from '../browser';
import type { Plan } from './plan';

const [wonder, film, ...seconds] = process.argv.slice(2);
const folder = path.join(MADE, wonder, film);
const { size: [width, height], hides: most, frames: all } = JSON.parse(readFileSync(path.join(folder, 'clouds.json'), 'utf8')) as Plan;
const frames = seconds.map((second) => Math.round(Number(second) * FRAMES_A_SECOND));

const hides: number[] = [];
/** Has every finished picture taken, in their order. */
const baked = (take: (picture: Buffer) => Promise<void> | void) => onGpu<typeof import('./clouds')>('kit/clouds/clouds.ts', 'bake', [`/@fs${folder}`, frames], (picture, hidden) => {
  hides.push(Number(hidden));
  return take(picture);
});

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
const hidden = Math.max(...hides);
const when = (frames[hides.indexOf(hidden)] ?? hides.indexOf(hidden)) / FRAMES_A_SECOND;
console.log(`they hide ${Math.round(hidden * 100)} % of the body at most, after ${when.toFixed(1)} seconds`);
if (hidden > most) throw new Error(`They hide too much of the body: ${most} at most`);
console.log(`${wonder} ${film}: ${frames.length || all} frames in ${Math.round((Date.now() - begun) / 1000)} seconds`);
