import { isPlace, LANDS, LOCATIONS, type Extent, type Point } from '@daoyuan/world-map/atlas';
import { around, holds, type Outline } from '../art/ground';
import { depthIn, PAINTED, precinctOf, SITES } from '../art/sites';
import { WONDER_IDS, WONDERS, type WonderId } from '../art/wonders';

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
const MEANT_FROM = 160;
const TARGETS = WONDER_IDS.map((id) => {
  const wonder = WONDERS[id];
  const bounds = 'bounds' in wonder ? wonder.bounds : wonder.body;
  return { id, bounds, line: wonder.line, place: 'place' in wonder ? wonder.place : null, width: bounds[2] - bounds[0] };
});
/** The Kun leaps in a sea that is a film, so it stays in the deep where a browser cannot decode one frame by frame. */
const wakes = (id: WonderId) => id !== 'kun' || typeof VideoDecoder !== 'undefined';

/** A place in front of a wonder wins, except where the place itself wakes it. */
export const wonderAt = (spot: Point, scale: number, place: string | null): WonderId | null => TARGETS.find((target) =>
  (place === null || target.place === place) && target.width * scale >= MEANT_FROM && inside(target, spot) && wakes(target.id),
)?.id ?? null;

/** The mortal land around a spot. */
export const landAt = (spot: Point): string | null => LANDS.find(({ extent }) => extent && holds(extent, spot))?.id ?? null;
