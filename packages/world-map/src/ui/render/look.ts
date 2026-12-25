import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { levelOf } from '../art/index';
import type { Window } from '../art/ground';

/** Where the reader looks: the middle of the stage in 亿里, and CSS pixels per 亿里. */
export type View = Readonly<{ east: number; north: number; scale: number }>;

/** The canvas in pixels, `ratio` of them to a CSS pixel. */
export type Size = Readonly<{ width: number; height: number; ratio: number }>;

/** A view on the canvas: all that changes only when the camera moves. */
export type Look = Size & Readonly<{
  view: View;
  /** Pixels per 亿里, and the level of the painting that has as many. */
  scale: number;
  level: number;
  /** The ground it shows. */
  ground: Extent;
  /** Where a spot is on the canvas, in pixels from the south-west corner. */
  on(spot: Point): Point;
}>;

/** One moment of the map. */
export type Moment = Readonly<{
  now: number;
  /** Since the last frame. */
  seconds: number;
  /** The scene's own clock, which every effect and 天机阁 follow. */
  clock: number;
  /** How far the reader has dragged the scene, in CSS pixels. */
  pan: readonly [x: number, y: number];
  /** The place or immortal domain that the reader points at and can choose. */
  pointed: string | null;
  /** The chosen places, which keep their marks where all others are lights. */
  chosen: ReadonlySet<string>;
  /** Whether the camera is on a flight, and what it shows is only passed by. */
  passing: boolean;
}>;
export type Frame = Moment & Readonly<{ look: Look }>;

/** The ground a view shows on a stage, or on a canvas at its own scale. */
export function groundOf({ east, north, scale }: View, { width, height }: Pick<Size, 'width' | 'height'>): Extent {
  const [halfWidth, halfHeight] = [width / 2 / scale, height / 2 / scale];
  return [east - halfWidth, north - halfHeight, east + halfWidth, north + halfHeight];
}

export function lookAt(view: View, size: Size): Look {
  const { width, height, ratio } = size;
  const scale = view.scale * ratio;
  return {
    ...size, view, scale, level: levelOf(scale),
    ground: groundOf({ ...view, scale }, size),
    // Asked for hundreds of spots in a frame, so it takes them without unpacking.
    on: (spot) => [(spot[0] - view.east) * scale + width / 2, (spot[1] - view.north) * scale + height / 2],
  };
}

/** Where a square of the ground is on the canvas. Rows run south and pictures run down, so it is drawn from its north-west corner. */
export const squareOf = (look: Look, west: number, north: number, units: number) => [...look.on([west, north]), units * look.scale, -units * look.scale];

/** Where a window of the ground is on the canvas. */
export const windowOf = (look: Look, [east, north, half]: Window) => squareOf(look, east - half, north + half, half * 2);

/** Whether a circle on the canvas touches it. */
export const touches = ({ width, height }: Size, [x, y]: Point, radius: number) => x > -radius && y > -radius && x < width + radius && y < height + radius;

/** Keeps the last answer, for work that has to be done again only when the camera moves. */
export function latest<Key extends object, Value>(work: (key: Key) => Value): (key: Key) => Value {
  let last: Readonly<{ key: Key; value: Value }> | undefined;
  return (key) => {
    if (last?.key !== key) last = { key, value: work(key) };
    return last.value;
  };
}
