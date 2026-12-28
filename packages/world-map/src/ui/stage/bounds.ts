import { isPlace, LANDS, LOCATIONS, type Extent, type Point } from '@daoyuan/world-map/atlas';
import { around, holds, type Outline } from '../art/ground';
import { landOf, type Changed } from '../art/lands';
import { MOONS, REFLECTIONS } from '../art/moons';
import { depthIn, PAINTED, precinctOf, SITES } from '../art/sites';
import { WONDER_IDS, WONDERS, type Wonder, type WonderId } from '../art/wonders';
import { clamp } from '../math';

/** 亿里 around a land and, as a share of its own size, around a place that is visited. */
const [LAND_MARGIN, SITE_MARGIN] = [180, 1.12];

/** The bounds that show a location whole; null for one that has no fixed place. */
export function boundsOf(id: string): Extent | null {
  const location = LOCATIONS.get(id);
  if (location && !isPlace(location) && location.extent) {
    const [west, south, east, north] = location.extent;
    return [west - LAND_MARGIN, south - LAND_MARGIN, east + LAND_MARGIN, north + LAND_MARGIN];
  }
  const view = SITES[id]?.view;
  return view ? around([view[0], view[1], view[2] * SITE_MARGIN]) : null;
}

/** The bounds of the land around a location, or of what shows the location itself. */
export function regionOf(id: string): Extent | null {
  const location = LOCATIONS.get(id);
  return boundsOf(location && isPlace(location) && location.land ? location.land : id);
}

/** Most outlines are far from the pointer. Only a nearby one needs its exact edge tested. */
const inside = ({ bounds, line }: Outline, spot: Point) => holds(bounds, spot) && depthIn(line, spot) > 0;

/** The place or immortal domain whose picture lies at a spot, at a moment and at so many CSS pixels per 亿里. */
export function paintedAt([east, north]: Point, seconds: number, scale: number): string | null {
  return PAINTED.find((id) => {
    const precinct = precinctOf(id, seconds, scale);
    const { at, unit } = precinct;
    return inside(precinct, [(east - at[0]) / unit, (north - at[1]) / unit]);
  }) ?? null;
}

/** CSS pixels across from which a wonder is large enough to be meant. Smaller ones leave a press to the land they lie in. */
const MEANT_FROM = 110;
/** Extra CSS pixels at each edge of a small target on a touch screen. */
export const FINGER_ROOM = 7;
/** At its first useful zoom a target up to this many CSS pixels wide fits under a fingertip. */
const FINGERTIP = 24;

/** A tap, or the first reflection entered between two pointer samples. Staying on a moon never starts another ripple. */
export function brushedMoon(count: number, scale: number, to: Point, from?: Point, finger = false): number {
  const [west, south, east, north] = MOONS.bounds;
  if ((east - west) * scale < MEANT_FROM) return -1;
  const [x, y] = from ?? to;
  if (Math.max(x, to[0]) < west || Math.min(x, to[0]) > east || Math.max(y, to[1]) < south || Math.min(y, to[1]) > north) return -1;
  const [dx, dy] = [to[0] - x, to[1] - y];
  const length2 = dx * dx + dy * dy;
  let [hit, first] = [-1, Infinity];
  for (let i = 0; i < count; i++) {
    const { at, radius } = REFLECTIONS[i];
    const [a, b] = [at[0] - x, at[1] - y];
    const reach = radius + (finger ? FINGER_ROOM : 1) / scale;
    if (from && a * a + b * b <= reach * reach) continue;
    const along = length2 ? clamp((a * dx + b * dy) / length2) : 0;
    if (along < first && (a - dx * along) ** 2 + (b - dy * along) ** 2 <= reach * reach) [hit, first] = [i, along];
  }
  return hit;
}

const OUTLINES = WONDER_IDS.map((id) => {
  const { place, changed, meantFrom = MEANT_FROM, ...untouched }: Wonder = WONDERS[id];
  return { id, place, meantFrom, untouched, changed: changed ?? untouched };
});
/** The wonder that lies at a spot, where these have changed their land. A place in front of it wins, except where the place itself wakes it. */
export const wonderAt = (spot: Point, scale: number, place: string | null, changed: Changed, finger = false): WonderId | null => OUTLINES.find((wonder) => {
  const outline = wonder[landOf(changed, wonder.id)];
  const { bounds: [west, , east] } = outline;
  if ((place !== null && wonder.place !== place) || (east - west) * scale < wonder.meantFrom) return false;
  // A fingertip can hide the entire window or figure.
  if (finger && wonder.meantFrom <= FINGERTIP) return depthIn(outline.line, spot) * scale > -FINGER_ROOM;
  return inside(outline, spot);
})?.id ?? null;

/** The mortal land around a spot. */
export const landAt = (spot: Point): string | null => LANDS.find(({ extent }) => extent && holds(extent, spot))?.id ?? null;
