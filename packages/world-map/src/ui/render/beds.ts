import type { Extent } from '@daoyuan/world-map/atlas';
import type { Picture } from '../art/index';
import { areaOf, type Frame } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import type { Draw } from './recorder';

/** Ground that a scene lays over the tiles, and how much of that shows from where the reader is. */
export type Bedding = Readonly<{ picture: Picture; ground: Extent; shown: number }>;

/** Lays them down as they arrive, the first at the bottom. */
export function layBeds(draw: Draw, { look, now }: Pick<Frame, 'look' | 'now'>, { rectangle, show }: Pick<Palette, 'rectangle' | 'show'>, beds: readonly Bedding[]) {
  for (const { picture, ground, shown } of beds) {
    const paint = show(picture, now);
    if (paint) draw({ pipeline: 'gate', mesh: rectangle, textures: { picture: paint.texture }, numbers: { area: areaOf(look, ground), opacity: shown * paintOpacity(now - paint.since) } });
  }
}
