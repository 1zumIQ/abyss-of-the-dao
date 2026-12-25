import { isPlace, LANDS, LOCATIONS, type Extent, type Point } from '@daoyuan/world-map/atlas';
import { depthIn, PAINTED, precinctOf, SITES } from '../art/sites';

/** 亿里 around a land and, as a share of its own size, around a place that is visited. */
const [LAND_MARGIN, SITE_MARGIN] = [180, 1.12];

export const around = (east: number, north: number, half: number): Extent => [east - half, north - half, east + half, north + half];

/** The bounds that show a location whole; null for one that has no fixed place. */
export function boundsOf(id: string): Extent | null {
  const location = LOCATIONS.get(id);
  if (location && !isPlace(location) && location.extent) {
    const [west, south, east, north] = location.extent;
    return [west - LAND_MARGIN, south - LAND_MARGIN, east + LAND_MARGIN, north + LAND_MARGIN];
  }
  const view = SITES[id]?.view;
  return view ? around(view[0], view[1], view[2] * SITE_MARGIN) : null;
}

/** The bounds of the land around a location, or of what shows the location itself. */
export function regionOf(id: string): Extent | null {
  const location = LOCATIONS.get(id);
  return boundsOf(location && isPlace(location) && location.land ? location.land : id);
}

/** The place or immortal domain whose picture lies at a spot, at a moment and at so many CSS pixels per 亿里. */
export function paintedAt([east, north]: Point, seconds: number, scale: number): string | null {
  return PAINTED.find((id) => {
    const { line, at, unit } = precinctOf(id, seconds, scale);
    return depthIn(line, [(east - at[0]) / unit, (north - at[1]) / unit]) > 0;
  }) ?? null;
}

/** The mortal land around a spot. */
export const landAt = ([east, north]: Point): string | null => LANDS.find(({ extent }) => (
  extent && east > extent[0] && north > extent[1] && east < extent[2] && north < extent[3]
))?.id ?? null;

export const meets = (a: Extent, b: Extent): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
