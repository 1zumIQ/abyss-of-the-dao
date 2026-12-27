/** A spot in the picture, in map units from where the Kun crosses the water: to the east, and up the picture. */
export type Seen = readonly [east: number, up: number];
/** A place on the sea, from there too: to the east and to the north. */
export type Place = readonly [east: number, north: number];
/** A spot in the world: to the east, to the north and up. */
export type Spot = readonly [east: number, north: number, up: number];
type Numbers = readonly number[];

export const TURN = 2 * Math.PI;

export const degrees = (value: number) => (value * Math.PI) / 180;
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (from: number, to: number, share: number) => from + (to - from) * share;
export const smoothstep = (low: number, high: number, value: number) => {
  const share = clamp((value - low) / (high - low));
  return share * share * (3 - 2 * share);
};

const each = <Of extends Numbers>(all: Of, make: (value: number, index: number) => number) => (
  all.map(make) as unknown as Of);
export const plus = <Of extends Numbers>(one: Of, other: Of) => each(one, (value, index) => value + other[index]);
export const minus = <Of extends Numbers>(one: Of, other: Of) => each(one, (value, index) => value - other[index]);
export const times = <Of extends Numbers>(all: Of, by: number) => each(all, (value) => value * by);
/** What lies such a share of the way from one to the other. */
export const between = <Of extends Numbers>(one: Of, other: Of, share: number) => (
  each(one, (value, index) => mix(value, other[index], share)));

/** The place on the sea that lies below a spot. */
export const below = ([east, north]: Spot): Place => [east, north];
/** The way in which a bearing points: 0 is east, 180 west and -90 towards the viewer. */
export const wayOf = (bearing: number): Place => [Math.cos(degrees(bearing)), Math.sin(degrees(bearing))];
/** The way from one place to another, as long as a map unit. */
export const wayFrom = (one: Place, other: Place): Place => {
  const way = minus(other, one);
  return times(way, 1 / Math.hypot(...way));
};
