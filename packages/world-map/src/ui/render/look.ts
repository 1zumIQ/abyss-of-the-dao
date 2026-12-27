import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { levelOf, scaleOf } from '../art/index';
import type { Land } from '../art/deer';
import type { Window } from '../art/ground';
import type { Awake } from '../life/deer';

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
  /** Canvas pixels for a detail drawn one CSS pixel wide close up. */
  detail: number;
  /** The level whose grain the water, sand and other surfaces carry. */
  patternLevel: number;
  /** The ground it shows. */
  ground: Extent;
  /** Where a spot is on the canvas, in pixels from the south-west corner. */
  on(spot: Point): Point;
}>;

/** What stands on the map for a location, in CSS pixels on the stage from its north-west corner: the mark of a place with its name beside it, or the name of a land. */
export type Sign = Readonly<{
  id: string;
  /** Whether it is a land, which has a name alone, and for a place whether the lore says where it lies, or only the painting does. */
  land: boolean;
  recorded: boolean;
  x: number;
  y: number;
  /** The label around its name, how many times as large that is drawn, and how much of it shows. */
  width: number;
  height: number;
  scale: number;
  opacity: number;
  /** How far the middle of the name stands from the mark, and on which side: 1 is the east. */
  offset: number;
  side: number;
  /** Whether it is on the stage at all, whether its name shows, and whether another name lies over its mark. */
  present: boolean;
  named: boolean;
  covered: boolean;
  /** Whether it can be chosen, is chosen, and is what the reader points at. */
  open: boolean;
  chosen: boolean;
  pointed: boolean;
}>;

/** What the signs of a moment go by. */
export type Signage = Readonly<{
  signs: readonly Sign[];
  /** How far the marks have come out of the lights that the painting has for them from afar, from 0 to 1, or below 0 while only the chosen one is a mark. */
  grown: number;
  /** Whether the stage is a minimap. */
  mini: boolean;
  /** Whether a phone's small marks are asked for. */
  small: boolean;
  /** The location that an inscription tells, whether along the bottom of the stage, whether the reader is so close that its distances would only cross the painting, and whether its land is out of sight. */
  told: Readonly<{ id: string; below: boolean; close: boolean; away: boolean }> | null;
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
  /** What the reader points at in the picture: a place or an immortal domain that can be chosen, or a wonder. */
  pointed: string | null;
  /** What the clock showed when a reader last woke each ruin. */
  woken: ReadonlyMap<string, number>;
  /** How the land over the beast of 东极青木域 lies, and since when that has been awake. */
  beast: Readonly<{ land: Land; awake?: Awake }>;
  /** The chosen places, which keep their marks where all others are lights. */
  chosen: ReadonlySet<string>;
  /** The size of the stage in CSS pixels. The canvas may be larger while that is on its way to another size; their south-east corners meet. */
  stage: Readonly<{ width: number; height: number }>;
  signage: Signage;
  /** Whether the camera moves, or did just now. */
  moving: boolean;
  /** Whether the camera is on a flight, and what it shows is only passed by. */
  passing: boolean;
}>;
export type Frame = Moment & Readonly<{ look: Look }>;

/** The ground a view shows on a stage, or on a canvas at its own scale. */
export function groundOf({ east, north, scale }: View, { width, height }: Pick<Size, 'width' | 'height'>): Extent {
  const [halfWidth, halfHeight] = [width / 2 / scale, height / 2 / scale];
  return [east - halfWidth, north - halfHeight, east + halfWidth, north + halfHeight];
}

/** Level 6 covers every place and wonder. Below this scale even the finest strokes shrink with the ground. */
const DETAIL_SCALE = scaleOf(6);

export function lookAt(view: View, size: Size): Look {
  const { width, height, ratio } = size;
  const scale = view.scale * ratio;
  // A pattern takes on finer detail up close. Farther out the same pattern covers the same ground.
  const patternScale = Math.max(view.scale, DETAIL_SCALE);
  return {
    ...size, view, scale, level: levelOf(scale),
    detail: scale / patternScale, patternLevel: levelOf(patternScale * ratio),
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
