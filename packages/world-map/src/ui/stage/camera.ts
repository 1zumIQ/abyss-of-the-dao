import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { middleOf } from '../art/ground';
import { closestAt } from '../art/index';
import type { Changed } from '../art/lands';
import { scaleOf, SCROLL } from '../art/scroll';
import { clamp, mix } from '../math';
import type { View } from '../render/look';
import type { Size } from './labels';

export const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;
/**
 * How a stage holds the picture: what lies over its edges, in CSS pixels, and the most of them it gives an 亿里, where that is
 * less than the painting allows. A framed area stands in the middle of the rest.
 */
export type Mount = Readonly<{ left: number; right: number; bottom: number; closest?: number }>;

/** The mortal world, which the map opens on. */
export const WORLD: Extent = [-4560, -5080, 6060, 4660];
/** The immortal realm above it. Its outer domains run on past the sides, so that it fills the stage instead of sharing it with the mortal world. */
export const HEAVEN: Extent = [-3850, 6700, 5350, 12_600];

/** How far north the immortal realm begins, between the two. */
export const REALM_BORDER = 5700;

const RHO = Math.SQRT2;

/** What the mount of a stage leaves free: its middle, from the middle of the stage, and its shorter side, in CSS pixels. */
type Opening = Readonly<{ x: number; y: number; reach: number }>;
const openingOf = ({ width, height }: Size, { left, right, bottom }: Mount): Opening => ({ x: (left - right) / 2, y: -bottom / 2, reach: Math.min(width - left - right, height - bottom) });

/** The view that shows in another opening what `view` shows in its own, enlarged as much as the opening is, or up to `most`. */
function reframed(view: View, from: Opening, to: Opening, most = Infinity): View {
  if (from.x === to.x && from.y === to.y && from.reach === to.reach) return view;
  const scale = Math.min(most, view.scale * (to.reach / from.reach));
  return { scale, east: view.east + from.x / view.scale - to.x / scale, north: view.north - from.y / view.scale + to.y / scale };
}

const sameView = (one: View, other: View) => one.east === other.east && one.north === other.north && one.scale === other.scale;

/** A view between two, for a stage as far between theirs. Every spot of the ground goes from one to the other in a straight line. */
function between(from: View, to: View, share: number): View {
  const scale = mix(from.scale, to.scale, share);
  const middle = (axis: 'east' | 'north') => (from[axis] * from.scale * (1 - share) + to[axis] * to.scale * share) / scale;
  return { scale, east: middle('east'), north: middle('north') };
}

/** The path between two views that feels even: it draws back, travels and closes in (van Wijk and Nuij, 2003). */
export function flightPath(from: View, to: View, width: number): Readonly<{ length: number; at: (distance: number) => View }> {
  const [w0, w1] = [width / from.scale, width / to.scale];
  const [dx, dy] = [to.east - from.east, to.north - from.north];
  const travel = Math.hypot(dx, dy);
  if (travel < w0 * 1e-3) {
    const length = Math.abs(Math.log(w1 / w0)) / RHO;
    return { length, at: (s) => ({ east: to.east, north: to.north, scale: from.scale * (to.scale / from.scale) ** (length > 0 ? s / length : 1) }) };
  }
  const slope = (w: number, sign: number) => {
    const b = (w1 ** 2 - w0 ** 2 + sign * RHO ** 4 * travel ** 2) / (2 * w * RHO ** 2 * travel);
    return Math.log(Math.sqrt(b * b + 1) - b);
  };
  const [r0, r1] = [slope(w0, 1), slope(w1, -1)];
  return {
    length: (r1 - r0) / RHO,
    at: (s) => {
      const share = (w0 / (RHO ** 2 * travel)) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0));
      return { east: from.east + share * dx, north: from.north + share * dy, scale: (width * Math.cosh(RHO * s + r0)) / (w0 * Math.cosh(r0)) };
    },
  };
}

/** `course` is where a flight stands after a share of its way, `planned` where that ends, and `to` where it shall end now that the stage may have changed. */
type Flight = Readonly<{ course: (share: number) => View; planned: View; to: View; begun: number | null; duration: number }>;

/** Where a flight stands: its course bends to its new end as it goes. */
function flownTo({ course, planned, to }: Flight, share: number): View {
  const { east, north, scale } = course(share);
  return { east: east + (to.east - planned.east) * share, north: north + (to.north - planned.north) * share, scale: scale * (to.scale / planned.scale) ** share };
}

/** A stage on its way to another size: what it had when it set out, and how far it has come. */
type Growth = Readonly<{ size: Size; opening: Opening; view: View; share: number }>;

/** How many pixels of the painting go to a CSS pixel where a reader comes closest to it. A screen with more of its own shows the same view, only sharper. */
export const finestRatio = (ratio: number) => Math.min(2, ratio);
/** How close a reader can come to a spot. */
export const closestTo = (changed: Changed, spot: Point, ratio: number) => closestAt(changed, spot) / finestRatio(ratio);

/**
 * The camera over the scroll. It changes only in `step` and `grow`, which the scene calls once a frame, so drags, wheels
 * and flights never render React.
 *
 * While the stage grows or shrinks, `size`, `mount` and `view` are already those it will have. What it shows until then
 * lies between them and what it set out with, as far along as the stage itself, so that the picture and its frame move as one.
 *
 * `ratioNow` says how many pixels of the canvas make a CSS pixel, and `changedNow` which wonders have changed their land, for that is painted finer elsewhere than it was.
 */
export function createCamera(ratioNow: () => number, changedNow: () => Changed) {
  let size: Size = { width: 1, height: 1 };
  let view: View = { east: 0, north: 0, scale: scaleOf(0) };
  let mount: Mount = { left: 0, right: 0, bottom: 0 };
  /** The size the stage has right now. */
  let box = size;
  let growth: Growth | null = null;
  /** The view of what is framed, on the stage as it is by then; null once the reader has moved it. */
  let goal: (() => View) | null = () => fitting(WORLD);
  let flight: Flight | null = null;
  let glide = { x: 0, y: 0 };
  let zooming: { scale: number; about: Point } | null = null;

  const farthest = ({ width, height } = size) => Math.min(height / (SCROLL[3] - SCROLL[1]), width / (SCROLL[2] - SCROLL[0])) * 0.98;
  const closest = () => mount.closest ?? Infinity;
  const nearestPainted = ({ east, north }: Pick<View, 'east' | 'north'>) => closestTo(changedNow(), [east, north], ratioNow());
  const nearest = (at: View) => Math.min(nearestPainted(at), closest());
  /** Keeps a view on the scroll. A dragged one may show some of the dark beyond the sides, so a place at the edge can stand in the middle. */
  const settle = (next: View, beyond = 0.5, on = size): View => {
    const scale = Math.max(next.scale, farthest(on));
    const [halfWidth, halfHeight] = [on.width / 2 / scale, on.height / 2 / scale];
    const within = (value: number, low: number, high: number, half: number) => (high - low < half * 2 ? (low + high) / 2 : clamp(value, low + half, high - half));
    return {
      scale,
      east: within(next.east, SCROLL[0] - halfWidth * beyond, SCROLL[2] + halfWidth * beyond, halfWidth),
      north: within(next.north, SCROLL[1] - halfHeight * beyond, SCROLL[3], halfHeight),
    };
  };
  /** The view that shows some bounds whole, enlarged up to `most`, and to `least` even where that shows no more than their middle. */
  const fitting = ([west, south, east, north]: Extent, most = Infinity, least = 0): View => {
    const { left, right, bottom } = mount;
    const fit = Math.min((size.width - left - right) / (east - west), (size.height - bottom) / (north - south));
    // On a tall stage a little of the sides gives way so the scroll fills its height.
    const filled = Math.min(size.height / (SCROLL[3] - SCROLL[1]), fit * 1.12);
    const scale = Math.min(closest(), most, Math.max(fit, filled, farthest(), least));
    // Beside an inscription a place at the edge of the scroll still stands clear of it, over some of the dark beyond.
    return settle({ east: (west + east) / 2 + (right - left) / 2 / scale, north: (south + north) / 2 - bottom / 2 / scale, scale }, left + bottom > 0 ? 0.5 : 0);
  };
  /** Keeps the ground in the middle of the opening, however the stage changes. */
  const holding = () => {
    const [held, from, most] = [view, openingOf(size, mount), Math.max(nearestPainted(view), view.scale)];
    return () => settle(reframed(held, from, openingOf(size, mount), Math.min(most, closest())));
  };
  /** The opening of the stage right now. */
  const openingNow = (): Opening => {
    const to = openingOf(size, mount);
    if (!growth) return to;
    const { opening: from, share } = growth;
    return { x: mix(from.x, to.x, share), y: mix(from.y, to.y, share), reach: mix(from.reach, to.reach, share) };
  };
  const shownNow = () => (growth ? between(growth.view, view, growth.share) : view);
  const halt = () => { flight = null; zooming = null; glide = { x: 0, y: 0 }; goal = null; };
  /** Has both ends of its way to another size show what a stage with such an opening does. */
  const show = (shown: View, opening: Opening) => {
    view = reframed(shown, opening, openingOf(size, mount));
    if (growth) growth = { ...growth, view: reframed(shown, opening, growth.opening) };
  };
  /** Flies to what the reader has framed from now on, in the time that its distance asks for or in so many milliseconds; 0 is at once. */
  const flyOn = (wanted: () => View, milliseconds?: number) => {
    halt();
    goal = wanted;
    const to = goal();
    if (milliseconds === 0) {
      show(to, openingOf(size, mount));
      return;
    }
    show(shownNow(), openingNow());
    const { length, at } = flightPath(view, to, size.width);
    flight = { course: (share) => at(length * share), planned: to, to, begun: null, duration: milliseconds ?? clamp(length * 760, 450, 2600) };
  };
  /** Moves what the stage shows. On its way to another size it moves both ends of the way alike, so that all between them follows. */
  const move = (moved: (from: View) => View) => {
    if (growth) growth = { ...growth, view: settle(moved(growth.view), 0.5, growth.size) };
    view = settle(moved(view));
  };
  /** Moves the picture by so many CSS pixels. */
  const shift = (x: number, y: number) => { move((from) => ({ ...from, east: from.east - x / from.scale, north: from.north + y / from.scale })); };
  /** Zooms about a spot of the ground, which stays where it is on the stage. */
  const zoomTo = (scale: number, [east, north]: Point) => {
    const by = Math.min(scale, Math.max(nearest(view), view.scale)) / view.scale;
    move((from) => ({ east: east + (from.east - east) / by, north: north + (from.north - north) / by, scale: from.scale * by }));
  };
  /** The spot of the ground at a point of the stage. */
  const groundAt = (x: number, y: number): Point => {
    const { east, north, scale } = shownNow();
    return [east + (x - box.width / 2) / scale, north - (y - box.height / 2) / scale];
  };

  return {
    /** What the stage shows. */
    get view() { return shownNow(); },
    /** The size it shows it at. */
    get size() { return box; },
    /** The aspect ratio of the painting clear of the controls and the inscription. */
    get aspect() { return (size.width - mount.left - mount.right) / (size.height - mount.bottom); },
    /** The size that holds the stage from now on. */
    get room(): Size { return growth ? { width: Math.max(box.width, size.width), height: Math.max(box.height, size.height) } : size; },
    /** Where a spot stands on the stage, in CSS pixels from its north-west corner. */
    at([east, north]: Point): Point {
      const { east: middle, north: height, scale } = shownNow();
      return [(east - middle) * scale + box.width / 2, (height - north) * scale + box.height / 2];
    },
    groundAt,
    /** The view it will come to rest on. */
    get bound() { return flight?.to ?? view; },
    /** The size at which it will. */
    get boundSize() { return size; },
    /** How near the view is, from 0 at the farthest to 1 at the nearest its spot allows. */
    get nearness() { return clamp(Math.log(view.scale / farthest()) / Math.log(nearest(view) / farthest()), 0, 1); },
    /** Whether the stage is still on its way to its size. */
    get growing() { return growth !== null; },
    /** Whether it is on its way to bounds it was sent to. */
    get flying() { return flight !== null; },
    /** Whether anything still moves on its own. */
    get moving() { return flight !== null || zooming !== null || Math.hypot(glide.x, glide.y) > 4; },
    /**
     * Takes in the size and the mount the stage will rest at, and the size it has `now`, if it is still on its way there.
     * What is framed stays framed, or else the ground the reader has moved to.
     */
    resize(next: Size, around = mount, now = next) {
      const setting: Growth = { size: now, opening: openingNow(), view: shownNow(), share: 0 };
      const from = openingOf(size, mount);
      const resized = !sameSize(next, size);
      if (resized) {
        goal ??= holding();
        zooming = null;
        glide = { x: 0, y: 0 };
      }
      [size, mount, box] = [next, around, now];
      growth = sameSize(now, next) ? null : setting;
      if (flight && goal) {
        const [before, to] = [flight, openingOf(size, mount)];
        flight = { ...before, course: (share) => reframed(flownTo(before, share), from, to), planned: reframed(before.to, from, to), to: goal() };
      } else if (goal && (resized || growth)) view = goal();
      else view = settle(view);
    },
    /** Shows so much of the way to its new size, from 0 to 1. */
    grow(share: number) {
      if (!growth) return;
      const { size: from } = growth;
      const side = (name: keyof Size) => from[name] + (size[name] - from[name]) * share;
      box = share === 1 ? size : { width: side('width'), height: side('height') };
      growth = share === 1 ? null : { ...growth, share };
    },
    /** Flies to `bounds` in the time their distance asks for, or in so many milliseconds; 0 is at once. */
    flyTo(bounds: Extent, milliseconds?: number) { flyOn(() => fitting(bounds), milliseconds); },
    /** Flies as near to the middle of `sight` as an encounter needs there, however little of the stage an inscription leaves, but no closer than a reader comes. */
    meet(sight: Extent, milliseconds?: number) {
      const [west, , east] = sight;
      const [x, y] = middleOf(sight);
      flyOn(() => fitting(sight, nearestPainted({ east: x, north: y }), Math.min(size.width, size.height) / (east - west)), milliseconds);
    },
    /** Goes at once to the view with which the map opens, as that comes to rest once the page has laid out all that is on the stage. */
    open() {
      flyOn(() => fitting(WORLD), 0);
      view = settle(view);
    },
    /**
     * Lends the camera to a wonder, whose paint allows so many pixels of the canvas to an 亿里 (`closestAt`). Gives where it sets out, where it comes back to, which is what the reader has the map framed for or was on the way to, and how close it may come.
     * The first two are views on the stage as it is by then. A stage that changes in the meantime goes by the second.
     */
    lend(finest: number): Readonly<{ start: () => View; home: () => View; most: number }> {
      const home = goal ?? holding();
      halt();
      // It may have been on its way, or with another one.
      const start = sameView(view, home()) ? home : holding();
      goal = home;
      return { start, home, most: finest / finestRatio(ratioNow()) };
    },
    /** Flies back to where it was lent, or on to where it was going then. */
    flyBack(home: () => View) { if (!sameView(view, home())) flyOn(home); },
    /** Stays where it is, whatever it was framed for. */
    hold: halt,
    /** Closes a share of the way to bounds that move. */
    follow(bounds: Extent, share: number) {
      goal = () => fitting(bounds);
      view = between(view, goal(), share);
    },
    /** A temporary view of a wonder, enlarged up to `most`. Holding a shot keeps the same view so the painting can rest. */
    frame(from: View, bounds: Extent, share: number, most: number) {
      if (share > 0 && share < 1) {
        const { length, at } = flightPath(from, fitting(bounds, most), size.width);
        view = settle(at(length * share));
        return;
      }
      const to = share === 0 ? from : fitting(bounds, most);
      if (!sameView(view, to)) view = to;
    },
    pan(x: number, y: number) {
      halt();
      shift(x, y);
    },
    /** Lets go of a drag at a speed in pixels per second. */
    release(x: number, y: number) { glide = { x: clamp(x, -2400, 2400), y: clamp(y, -2400, 2400) }; },
    /** Zooms about a point of the stage: at once for a pinch, eased for a wheel or a button. */
    zoom(factor: number, x = box.width / 2, y = box.height / 2, eased = true) {
      const from = zooming?.scale ?? view.scale;
      halt();
      const scale = clamp(from * factor, farthest(), Math.max(nearest(view), view.scale));
      const about = groundAt(x, y);
      if (eased) zooming = { scale, about };
      else zoomTo(scale, about);
    },
    /** Zooms at once to a nearness between 0 and 1. */
    approach(nearness: number) {
      halt();
      zoomTo(farthest() * (nearest(view) / farthest()) ** nearness, groundAt(box.width / 2, box.height / 2));
    },
    /** Moves by one frame. */
    step(now: number, seconds: number) {
      if (flight) {
        const begun = flight.begun ?? now;
        flight = { ...flight, begun };
        const time = clamp((now - begun) / flight.duration, 0, 1);
        const share = time < 0.5 ? 2 * time * time : 1 - 2 * (1 - time) ** 2;
        // A wide moment of the path may not show what lies beyond the scroll.
        view = settle(flownTo(flight, share));
        // What the stage set out with flies on as well.
        if (growth) growth = { ...growth, view: settle(reframed(flight.course(share), openingOf(size, mount), growth.opening), 0.5, growth.size) };
        if (time < 1) return;
        view = flight.to;
        flight = null;
      } else if (zooming) {
        const { scale, about } = zooming;
        zoomTo(view.scale * (scale / view.scale) ** (1 - Math.exp(-seconds * 11)), about);
        // A reader can come from finer paint than there is here. The limit only stops a zoom in.
        if (Math.abs(Math.log(scale / view.scale)) < 0.002 || (scale > view.scale && view.scale >= nearest(view))) zooming = null;
      } else if (Math.hypot(glide.x, glide.y) > 4) {
        shift(glide.x * seconds, glide.y * seconds);
        const slowed = Math.exp(-seconds * 4.2);
        glide = { x: glide.x * slowed, y: glide.y * slowed };
      }
    },
  };
}
export type Camera = ReturnType<typeof createCamera>;
