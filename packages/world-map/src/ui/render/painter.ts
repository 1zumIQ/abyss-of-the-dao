import type { Picture } from '../art/index';
import type { Land } from '../art/ground';
import type { Changed } from '../art/lands';
import type { Device, Mesh, Texture } from './device';
import type { Films, Wanted } from './films';
import type { Frame, Look } from './look';
import type { Pictures } from './pictures';
import type { Pipeline, PlaneName } from './pipelines';
import type { Draw } from './recorder';

/** What the painters of the wonders paint with. */
export type Palette = Readonly<{
  mesh: Device['mesh'];
  /** The unit square, once and for each area in which something rests. */
  quad: Mesh; rectangle: Mesh;
  /** What everything over the painting reads, and a picture of nothing in the place of one that has not come. */
  surroundings: Readonly<Record<PlaneName | 'grainMap', Texture>>; blank: Texture;
  show: Pictures['show'];
  films: Pick<Films, 'show'>;
}>;

/** What a wonder takes at a moment. */
export type Needs = Readonly<{
  /** The most urgent first. */
  pictures: readonly Picture[];
  /** One pipeline the driver can prepare ahead of time, without holding up the wonder's clock. */
  prepare?: Pipeline;
  /** The one that shows first before all others. */
  films?: readonly Wanted[];
  /** Whether all of the pictures have to be there by now. If they are not when this is said for the first time, its time stands still until they are. */
  waits?: boolean;
}>;

/** What of a frame a wonder goes by. */
export type WonderFrame = Pick<Frame, 'look' | 'now' | 'clock' | 'pointed' | 'pointer' | 'awake' | 'pressed' | 'changed' | 'lake' | 'veins' | 'rabbit' | 'moving'>;
/** How the land lies that the map paints under a wonder which is up, and how far the haze goes by the maps of the land that it will leave behind, from 0 to 1. */
type Lies = Readonly<{ land: Land; share: number }>;
/** Paints one wonder. */
export type WonderPainter = Readonly<{
  /** The pictures by which a view shows it while it sleeps, as large as they show there, where these have changed their land. */
  asleep?(look: Look, changed: Changed): readonly Picture[];
  /** Looks ahead at a frame before anything of that is painted, and says what it takes beyond those. `stays` is whether a reader has been over it for a while. */
  needs?(frame: WonderFrame, stays: boolean): Needs | undefined;
  /** With what it is drawn once it is awake, and whether that takes films. */
  draws: readonly Pipeline[];
  filmed?: boolean;
  /** One that changes its land says how that lies while it is awake. */
  lies?(frame: WonderFrame): Lies | undefined;
  /** Lays land over the tiles, paints it into the land, and paints what of it rises over the names. */
  ground?(draw: Draw, frame: WonderFrame): void;
  paint?(draw: Draw, frame: WonderFrame, rush?: number): void;
  over?(draw: Draw, frame: WonderFrame): void;
}>;
