import type { Point } from '@daoyuan/world-map/atlas';
import type { Land, Window } from '../art/ground';
import type { Picture } from '../art/index';
import type { Changed } from '../art/lands';
import type { Course } from '../life/course';
import type { Drag, Hand, Press, Touch } from '../life/interaction';
import type { Laid } from './cutouts';
import type { LivingLayers } from './living-layers';
import type { Frame, Look } from './look';
import type { Needs, Palette } from './painter';
import type { Pipeline } from './pipelines';
import type { Draw } from './recorder';

/** An encounter lives as long as the map. Only its drawing is made anew on a new graphics device. */
export type Encounter = Readonly<{
  mount(palette: Palette): Drawing;
  /** Leave a resting picture on a map without motion. */
  still?: boolean;
  course?: Course;
  /** The ground from which it begins well inside and as near as it takes to begin, even on a phone, where no outline tells that. */
  sight?: Window;
  /** Whether it listens for more taps, so that a double click on it does not zoom. */
  taps?: boolean;
  /** Refine a hit inside the outline. A negative part leaves the press to the place below. */
  part?(spot: Point, scale: number, room: number, since?: number): number;
  /** A press normally plays the course. Return false while waiting for more input. */
  press?(event: Press): boolean;
  /** Seconds after which a finger or the mouse that rests on it takes hold of it. The press then says so, and until the hand is gone it moves the camera no more. */
  holds?: number;
  /** The hand has `lifted` off what it held, or was lost. */
  loosen?(lifted: boolean, since?: number): void;
  /** The reader took the camera or pressed elsewhere. */
  interrupt?(): void;
  /** Keep the last touch lit while waiting for another. */
  lit?(now: number): boolean;
}>;

/** The device-bound part of an encounter, including input that depends on its last drawing. */
export type Drawing = Readonly<{
  asleep?(look: Look, changed: Changed): readonly Picture[];
  needs?(frame: Frame, stays: boolean): Needs | undefined;
  /** What it is drawn with, in the order in which it is needed. Its time waits until the driver has made all of that, and each is drawn with out of sight beforehand (`warm-up.ts`). */
  draws?: readonly Pipeline[];
  /** What only a later part of it takes, from when the driver may see to that. Nothing waits for it. */
  later?: readonly Pipeline[];
  /** Whether it hides the whole map at this moment, of which then nothing is painted. */
  hides?(frame: Frame): boolean;
  filmed?: boolean;
  /** Whether the pictured target is currently open to a press. */
  open?: boolean;
  lies?(frame: Frame): Readonly<{ land: Land; share: number }> | undefined;
  lay?(frame: Frame): Laid | undefined;
  ground?(draw: Draw, frame: Frame): void;
  paint?(draw: Draw, frame: Frame, laid: readonly Laid[], rush: number): void;
  /** In front of the moving scenery, just before the weather of the surrounding land. */
  weather?(draw: Draw, frame: Frame, fall: LivingLayers['fall']): void;
  over?(draw: Draw, frame: Frame): void;
  /** Without a tap a figure covers the ground beneath it but offers nothing. */
  under?(spot: Point, room: number): Readonly<{ tap?(clock: number): void }> | undefined;
  approach?(spot: Point, clock: number): boolean;
  /** A stroke can start the same action as a tap. */
  brush?(hand: Hand): Touch | void;
  lift?(): void;
  drag?(drag: Drag): void;
}>;
