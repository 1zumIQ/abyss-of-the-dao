import { give, openGpu } from '../../kit/gpu';
import { artistOf } from './artist';
import type { Film } from './film';
import { packerOf } from './packer';

/** Opens the graphics card for a film. Shaders read and write its pictures at once, which takes the second tier. */
async function studioOf(film: Film) {
  const gpu = await openGpu('texture-formats-tier2');
  return { ...await artistOf(gpu, film), ...packerOf(gpu, film) };
}

/** Draws the pictures of a film, stretch by stretch, each from one to before another, and gives their sheets with their numbers. */
export async function bake(film: Film, stretches: readonly (readonly [from: number, to: number])[]) {
  const { paper, draw, pack } = await studioOf(film);
  // In single precision, as the shaders have it: whether what begins with a picture is in it hangs on the last digit.
  const timeOf = (picture: number) => Math.fround(Math.fround(film.begins) + Math.fround(picture / film.pace));
  let [first, second] = [paper(), paper()];
  const between = paper();
  for (const [from, to] of stretches) {
    await draw(timeOf(from), first);
    for (let picture = from; picture < to; picture += 1) {
      await draw(timeOf(picture + 1), second);
      await draw(timeOf(picture + 0.5), between);
      await give(await pack(first, between, second), picture);
      [first, second] = [second, first];
    }
  }
}

/** Draws single moments, so many seconds after the press, and gives them as pictures to look at. */
export async function look(film: Film, moments: readonly number[]) {
  const { paper, draw, show } = await studioOf(film);
  const picture = paper();
  for (const seconds of moments) {
    await draw(seconds, picture);
    await give(await show(picture), seconds);
  }
}
