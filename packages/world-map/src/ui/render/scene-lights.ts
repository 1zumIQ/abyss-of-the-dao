import type { Point } from '@daoyuan/world-map/atlas';
import { SHEETS } from '../art/index';
import { BEACONS, EFFECTS, markedness } from '../life/atmosphere';
import { flashesOf, type Strike } from '../life/storm';
import { chance, chanceAt, smooth, wander } from '../math';
import { EFFECT, MOST_EFFECTS, MOST_FLASHES, MOST_RESTING } from './contract';
import { touches, type Frame, type Look } from './look';
import { joined } from './meshes';

/** Boats that lie still or give but a little with the water, by their middle and half their length: rings run out from them. */
const RESTING = SHEETS.flatMap(({ pieces }) => pieces)
  .filter(({ kind, course: [from, to] = [[0, 0], [0, 0]] }) => kind === 'boat' && Math.hypot(to[0] - from[0], to[1] - from[1]) < 2.5)
  .map(({ hinge, end }) => ({ at: hinge, half: Math.hypot(end[0] - hinge[0], end[1] - hinge[1]) }));
/** Radius in CSS pixels below which the light of a place is too small to play. */
const LEAST_EFFECT = 9;
/** How wide the light of a place still is, in CSS pixels, just before its mark takes over: as wide as the point that the mark begins as. */
const LEAST_BEACON = 9;
/** The lights of the places, each with its reach across the ground in 亿里 and the seconds of its own breath. */
const LIGHTS = BEACONS.map((beacon, index) => ({ ...beacon, width: 150 + 50 * chance(index, 81), pace: 2.4 + 2.2 * chance(index, 82) }));
// The recorder already clears the unused rows of every uniform block.
const NO_FLASHES = { flash: [], flashHue: [] } as const;
const NO_BEACONS = new Float32Array(0);

/** The places whose light plays in a view, the largest first. */
export function placesIn(look: Look) {
  const least = LEAST_EFFECT * look.ratio;
  const places = EFFECTS.map((effect) => ({ effect, at: look.on(effect.at), radius: effect.radius * look.scale }))
    .filter(({ at, radius }) => radius > least && touches(look, at, radius))
    .sort((a, b) => b.radius - a.radius).slice(0, MOST_EFFECTS);
  return {
    place: places.flatMap(({ effect, at, radius }) => [...at, radius, EFFECT[effect.kind]]),
    tint: places.flatMap(({ effect: { hue, strength }, radius }) => [...hue, strength * smooth(radius / least - 1)]),
  };
}

/** The boats that lie still in a view, each with a number of its own; none has rings around it where nothing moves. */
export function boatsIn({ view, width, height, scale, on }: Look, still: boolean) {
  const near = ([east, north]: Point) => Math.abs(east - view.east) * scale < width * 0.55 && Math.abs(north - view.north) * scale < height * 0.55;
  const boats = still ? [] : RESTING.filter(({ at }) => near(at)).slice(0, MOST_RESTING);
  return { resting: boats.flatMap(({ at, half }) => [...on(at), half * scale, chanceAt(at)]) };
}

/** The strikes that light a view at a moment, the brightest first; none where nothing moves. */
export function flashesIn({ view, width, height, scale, on }: Look, strikes: readonly Strike[]) {
  if (!strikes.length) return NO_FLASHES;
  const flashes = flashesOf(strikes, { at: [view.east, view.north], radius: Math.hypot(width, height) / 2 / scale }).slice(0, MOST_FLASHES);
  if (!flashes.length) return NO_FLASHES;
  return {
    flash: flashes.flatMap(({ at, radius, brightness }) => [...on(at), radius * scale, brightness]),
    flashHue: flashes.flatMap(({ hue }) => [...hue, 0]),
  };
}

/** The lights of the places seen from afar, as rows of a `beacon`. Where a mark stands there is none. `drawn` says how far the pointer has drawn a light out, from 0 to 1. */
export function beaconsIn({ look: { view, ratio, scale, on }, clock, chosen }: Pick<Frame, 'look' | 'clock' | 'chosen'>, drawn: (id: string) => number): Float32Array {
  const near = markedness(view.scale);
  if (near >= 0) return NO_BEACONS;
  const point = LEAST_BEACON * ratio;
  const shown = smooth(-near);
  return joined(LIGHTS.flatMap(({ id, at, hue, width, pace }, index) => {
    if (chosen.has(id)) return [];
    const [awake, breath] = [smooth(drawn(id)), wander(clock / pace, index)];
    // Its halo shrinks with the place, leaving just the point to find it by on the whole scroll.
    const wide = Math.hypot(point, width * scale) * (1 + 0.45 * awake);
    return [[...on(at), point + (wide - point) * shown, breath + (1 - breath) * awake, ...hue]];
  }));
}
