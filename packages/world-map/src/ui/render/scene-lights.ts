import type { Point } from '@daoyuan/world-map/atlas';
import { SHEETS } from '../art/index';
import { EFFECTS } from '../life/atmosphere';
import { chance } from '../life/living';
import { flashesAt } from '../life/storm';
import { EFFECT, MOST_EFFECTS, MOST_FLASHES, MOST_RESTING } from './contract';
import { touches, type Look } from './look';

/** Boats that lie still or give but a little with the water, by their middle and half their length: rings run out from them. */
const RESTING = SHEETS.flatMap(({ pieces }) => pieces)
  .filter(({ kind, course: [from, to] = [[0, 0], [0, 0]] }) => kind === 'boat' && Math.hypot(to[0] - from[0], to[1] - from[1]) < 2.5)
  .map(({ hinge, end }) => ({ at: hinge, half: Math.hypot(end[0] - hinge[0], end[1] - hinge[1]) }));
/** Pixels of a CSS pixel below which the light of a place is too small to play. */
const LEAST_EFFECT = 9;

/** Lists of numbers laid one after the other in a list of a fixed length; what is left stays nothing. */
function packed(rows: readonly (readonly number[])[], length: number): Float32Array {
  const list = new Float32Array(length);
  list.set(rows.flat());
  return list;
}

/** The places whose light plays in a view, the largest first. */
export function placesIn(look: Look) {
  const places = EFFECTS.map((effect) => ({ effect, at: look.on(effect.at), radius: effect.radius * look.scale }))
    .filter(({ at, radius }) => radius > LEAST_EFFECT * look.ratio && touches(look, at, radius))
    .sort((a, b) => b.radius - a.radius).slice(0, MOST_EFFECTS);
  return {
    place: packed(places.map(({ effect, at, radius }) => [...at, radius, EFFECT[effect.kind]]), MOST_EFFECTS * 4),
    tint: packed(places.map(({ effect: { hue, strength } }) => [...hue, strength]), MOST_EFFECTS * 4),
  };
}

/** The boats that lie still in a view, each with a number of its own; none has rings around it where nothing moves. */
export function boatsIn({ view, width, height, scale, on }: Look, still: boolean) {
  const near = ([east, north]: Point) => Math.abs(east - view.east) * scale < width * 0.55 && Math.abs(north - view.north) * scale < height * 0.55;
  const boats = still ? [] : RESTING.filter(({ at }) => near(at)).slice(0, MOST_RESTING);
  return { resting: packed(boats.map(({ at, half }) => [...on(at), half * scale, chance(Math.round(at[0] * 8), Math.round(at[1] * 8))]), MOST_RESTING * 4) };
}

/** The strikes that light a view at a moment, the brightest first; none where nothing moves. */
export function flashesIn({ view, width, height, scale, on }: Look, clock: number, still: boolean) {
  const flashes = still ? [] : flashesAt(clock, { at: [view.east, view.north], radius: Math.hypot(width, height) / 2 / scale }).slice(0, MOST_FLASHES);
  return {
    flash: packed(flashes.map(({ at, radius, brightness }) => [...on(at), radius * scale, brightness]), MOST_FLASHES * 4),
    flashHue: packed(flashes.map(({ hue }) => [...hue, 0]), MOST_FLASHES * 4),
  };
}
