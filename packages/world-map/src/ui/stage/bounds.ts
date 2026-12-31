import { isPlace, LANDS, LOCATIONS, type Extent, type Point } from '@daoyuan/world-map/atlas';
import { MEANT_FROM, TARGET_IDS, TARGETS, type Target, type TargetId } from '../art/encounters';
import { around, holds, middleOf, type Outline } from '../art/ground';
import { landOf, type Changed } from '../art/lands';
import { depthIn, PAINTED, precinctOf, SITES } from '../art/sites';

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

/** How wide a target shows at the least on a stage whose shorter side has so many CSS pixels. Everything else goes by that. */
const [SEEN, SEEN_ON] = [60, 400];
/** The ground around a target from which it answers. */
export function sightOf(id: TargetId): Extent {
  const { bounds, meantFrom = MEANT_FROM }: Target = TARGETS[id];
  return around([...middleOf(bounds), (bounds[2] - bounds[0]) * SEEN_ON / 2 / Math.max(SEEN, 1.3 * meantFrom)]);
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

/** Extra CSS pixels at each edge of a small target on a touch screen. */
export const FINGER_ROOM = 7;
/** At its first useful zoom a target up to this many CSS pixels wide fits under a fingertip. */
const FINGERTIP = 24;

const OUTLINES = TARGET_IDS.map((id) => {
  const { place, changed, meantFrom = MEANT_FROM, ...untouched }: Target = TARGETS[id];
  return { id, place, meantFrom, untouched, changed: changed ?? untouched };
});
/** The painted target that lies at a spot, where these have changed their land. A place in front of it wins, except where the place itself wakes it. */
export const targetAt = (spot: Point, scale: number, place: string | null, changed: Changed, finger = false): TargetId | null => OUTLINES.find((target) => {
  const outline = target[landOf(changed, target.id)];
  const { bounds: [west, , east] } = outline;
  if ((place !== null && target.place !== place) || (east - west) * scale < target.meantFrom) return false;
  // A fingertip can hide the entire window or figure.
  if (finger && target.meantFrom <= FINGERTIP) return depthIn(outline.line, spot) * scale > -FINGER_ROOM;
  return inside(outline, spot);
})?.id ?? null;

/** The mortal land around a spot. */
export const landAt = (spot: Point): string | null => LANDS.find(({ extent }) => extent && holds(extent, spot))?.id ?? null;
