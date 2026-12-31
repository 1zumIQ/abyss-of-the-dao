import type { Picture } from '../art/index';
import type { Cutouts } from './cutouts';
import type { Device, Mesh, Texture } from './device';
import type { Films, Wanted } from './films';
import type { Pictures } from './pictures';
import type { Pipeline, PlaneName } from './pipelines';

/** What an encounter is mounted with on a device. */
export type Palette = Readonly<{
  device: Device;
  mesh: Device['mesh'];
  /** The unit square, once and for each area in which something rests. */
  quad: Mesh; rectangle: Mesh;
  /** What everything over the painting reads, and a picture of nothing in the place of one that has not come. */
  surroundings: Readonly<Record<PlaneName | 'grainMap', Texture>>; blank: Texture;
  show: Pictures['show'];
  films: Pick<Films, 'show'>;
  cutouts: Cutouts;
  /** Whether nothing moves by itself. */
  still: boolean;
  /** Tells that the encounter has been found, as often as it likes. One with a course is found without that. */
  discover(): void;
}>;

/** What an encounter takes at a moment. */
export type Needs = Readonly<{
  /** The most urgent first. */
  pictures: readonly Picture[];
  /** One pipeline the driver can prepare ahead of time, without holding up the encounter's clock. */
  prepare?: Pipeline;
  /** The one that shows first before all others. */
  films?: readonly Wanted[];
  /** Whether all of the pictures have to be there by now. If they are not when this is said for the first time, its time stands still until they are. */
  waits?: boolean;
}>;
