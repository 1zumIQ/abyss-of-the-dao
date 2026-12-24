import { LANDS, type Extent } from '@daoyuan/world-map/atlas';
import { SITES } from '../art/sites';

/** 亿里 around a land and, as a share of its own size, around a place that is visited. */
const [LAND_MARGIN, SITE_MARGIN] = [180, 1.12];

export const around = (east: number, north: number, half: number): Extent => [east - half, north - half, east + half, north + half];

/** The bounds that show a location whole; null for one that has no fixed place. */
export function boundsOf(id: string): Extent | null {
  const extent = LANDS.find((land) => land.id === id)?.extent;
  if (extent) {
    const [west, south, east, north] = extent;
    return [west - LAND_MARGIN, south - LAND_MARGIN, east + LAND_MARGIN, north + LAND_MARGIN];
  }
  const view = SITES[id]?.view;
  return view ? around(view[0], view[1], view[2] * SITE_MARGIN) : null;
}

/** The land or immortal domain at a spot. */
export function landAt(east: number, north: number): string | null {
  return LANDS.find(({ id, extent }) => {
    const bounds = extent ?? boundsOf(id);
    return bounds !== null && east > bounds[0] && north > bounds[1] && east < bounds[2] && north < bounds[3];
  })?.id ?? null;
}

export const meets = (a: Extent, b: Extent): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
