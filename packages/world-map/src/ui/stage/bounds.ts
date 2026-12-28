import { isPlace, LANDS, LOCATIONS, type Extent, type Point } from '@daoyuan/world-map/atlas';
import { around, holds, type Outline } from '../art/ground';
import { landOf, type Changed } from '../art/lands';
import { depthIn, PAINTED, precinctOf, SITES } from '../art/sites';
import { WONDER_IDS, WONDERS, type Wonder, type WonderId } from '../art/wonders';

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
const OUTLINES = WONDER_IDS.map((id) => {
  const { place, changed, ...untouched }: Wonder = WONDERS[id];
  return { id, place, untouched, changed: changed ?? untouched };
});
/** The wonder that lies at a spot, where these have changed their land. A place in front of it wins, except where the place itself wakes it. */
export const wonderAt = (spot: Point, scale: number, place: string | null, changed: Changed): WonderId | null => OUTLINES.find((wonder) => {
  const outline = wonder[landOf(changed, wonder.id)];
  const { bounds: [west, , east] } = outline;
  return (place === null || wonder.place === place) && (east - west) * scale >= MEANT_FROM && inside(outline, spot);
})?.id ?? null;

/** The mortal land around a spot. */
export const landAt = (spot: Point): string | null => LANDS.find(({ extent }) => extent && holds(extent, spot))?.id ?? null;
