import type { Picture } from '../art/index';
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
  films?: readonly Wanted[];
  /** Whether its time stands still until all of the pictures are there. */
  waits?: boolean;
}>;

/** What of a frame a wonder goes by. */
export type WonderFrame = Pick<Frame, 'look' | 'now' | 'clock' | 'pointed' | 'awake' | 'land'>;
/** Paints one wonder. */
export type WonderPainter = Readonly<{
  /** Makes it ready before it first shows, step by step. */
  prepare?(): Generator<undefined, void, undefined>;
  /** The pictures by which a view shows it while it sleeps, as large as they show there. */
  asleep?(look: Look): readonly Picture[];
  /** Looks ahead at a frame before anything of that is painted, and says what it takes beyond those. `stays` is whether a reader has been over it for a while. */
  needs?(frame: WonderFrame, stays: boolean): Needs | undefined;
  /** What it cannot do without while its time goes on, and whether it cannot do without films. */
  draws?: readonly Pipeline[];
  filmed?: boolean;
  /** Lays land over the tiles, paints it into the land, and paints what of it rises over the names. */
  ground?(draw: Draw, frame: WonderFrame): void;
  paint?(draw: Draw, frame: WonderFrame): void;
  over?(draw: Draw, frame: WonderFrame): void;
}>;
