import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { FINEST_LEVEL, scaleOf, SCROLL, tileAt, WHOLE_LEVEL } from '../art/index';
import type { View } from '../render/look';

type Size = Readonly<{ width: number; height: number }>;
/** What lies over the stage's edges, in CSS pixels. A framed area stands in the middle of the rest. */
export type Margins = Readonly<{ left: number; right: number; bottom: number }>;

/** The mortal world, which the map opens on. */
export const WORLD: Extent = [-4560, -5080, 6060, 4660];
/** The immortal realm above it. Its outer domains run on past the sides, so that it fills the stage instead of sharing it with the mortal world. */
export const HEAVEN: Extent = [-3850, 6700, 5350, 12_600];

/** How far north the immortal realm begins, between the two. */
export const REALM_BORDER = 5700;

/** How much farther than its painted pixels a spot may be enlarged. */
const OVERZOOM = 1.7;
const RHO = Math.SQRT2;
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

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

/** The finest level painted at a spot. */
export function levelAt(east: number, north: number): number {
  let level = FINEST_LEVEL;
  while (level > WHOLE_LEVEL && !tileAt(level, east, north)) level -= 1;
  return level;
}

/**
 * The camera over the scroll. It changes only in `step`, which the scene calls once
 * a frame, so drags, wheels and flights never render React.
 */
export function createCamera(ratio: number) {
  let size: Size = { width: 1, height: 1 };
  let view: View = { east: 0, north: 0, scale: scaleOf(0) };
  let margins: Margins = { left: 0, right: 0, bottom: 0 };
  let goal: Readonly<{ bounds: Extent }> | null = { bounds: WORLD };
  /** Whether the view still eases to its goal after the stage changed. */
  let settling = false;
  /** `planned` is where its path ends, and `to` where it shall end now that the stage may have changed. */
  let flight: (ReturnType<typeof flightPath> & { planned: View; to: View; begun: number | null; duration: number }) | null = null;
  let glide = { x: 0, y: 0 };
  let zooming: { scale: number; x: number; y: number } | null = null;

  const farthest = () => Math.min(size.height / (SCROLL[3] - SCROLL[1]), size.width / (SCROLL[2] - SCROLL[0])) * 0.98;
  const nearest = (at: View) => (scaleOf(levelAt(at.east, at.north)) * OVERZOOM) / ratio;
  /** Keeps a view on the scroll. A dragged one may show some of the dark beyond the sides, so a place at the edge can stand in the middle. */
  const settle = (next: View, beyond = 0.5): View => {
    const scale = Math.max(next.scale, farthest());
    const [halfWidth, halfHeight] = [size.width / 2 / scale, size.height / 2 / scale];
    const within = (value: number, low: number, high: number, half: number) => (high - low < half * 2 ? (low + high) / 2 : clamp(value, low + half, high - half));
    return {
      scale,
      east: within(next.east, SCROLL[0] - halfWidth * beyond, SCROLL[2] + halfWidth * beyond, halfWidth),
      north: within(next.north, SCROLL[1] - halfHeight * beyond, SCROLL[3], halfHeight),
    };
  };
  const fitting = ([west, south, east, north]: Extent): View => {
    const { left, right, bottom } = margins;
    const fit = Math.min((size.width - left - right) / (east - west), (size.height - bottom) / (north - south));
    // On a tall stage a little of the sides gives way so the scroll fills its height.
    const filled = Math.min(size.height / (SCROLL[3] - SCROLL[1]), fit * 1.12);
    const scale = Math.max(fit, filled, farthest());
    // Beside an inscription a place at the edge of the scroll still stands clear of it, over some of the dark beyond.
    return settle({ east: (west + east) / 2 + (right - left) / 2 / scale, north: (south + north) / 2 - bottom / 2 / scale, scale }, left + bottom > 0 ? 0.5 : 0);
  };
  const halt = () => { flight = null; zooming = null; settling = false; glide = { x: 0, y: 0 }; goal = null; };
  const zoomTo = (scale: number, x: number, y: number) => {
    const next = Math.min(scale, Math.max(nearest(view), view.scale));
    const { width, height } = size;
    const [offsetX, offsetY] = [x - width / 2, y - height / 2];
    view = settle({ east: view.east + offsetX / view.scale - offsetX / next, north: view.north - offsetY / view.scale + offsetY / next, scale: next });
  };

  return {
    get view() { return view; },
    get size() { return size; },
    /** Where a spot stands on the stage, in CSS pixels from its north-west corner. */
    at: ([east, north]: Point): Point => [(east - view.east) * view.scale + size.width / 2, (view.north - north) * view.scale + size.height / 2],
    /** The view it is flying to, or else the one it has. */
    get bound() { return flight?.to ?? view; },
    /** How near the view is, from 0 at the farthest to 1 at the nearest its spot allows. */
    get nearness() { return clamp(Math.log(view.scale / farthest()) / Math.log(nearest(view) / farthest()), 0, 1); },
    /** Whether anything still moves on its own. */
    get moving() { return flight !== null || zooming !== null || settling || Math.hypot(glide.x, glide.y) > 4; },
    /** Keeps what the reader framed when the stage, or what lies over its edges, changes: at once, or easing towards it frame by frame. */
    resize(next: Size, { margins: around = margins, eased = false }: Readonly<{ margins?: Margins; eased?: boolean }> = {}) {
      size = next;
      margins = around;
      if (flight && goal) flight = { ...flight, to: fitting(goal.bounds) };
      if (!goal || flight) view = settle(view);
      else if (eased) settling = true;
      else view = fitting(goal.bounds);
    },
    /** Where a flight to `bounds` would end. */
    fitting,
    /** Flies to `bounds` in the time their distance asks for, or in so many milliseconds; 0 is at once. */
    flyTo(bounds: Extent, milliseconds?: number) {
      halt();
      goal = { bounds };
      const to = fitting(bounds);
      if (milliseconds === 0) { view = to; return; }
      const path = flightPath(view, to, size.width);
      flight = { ...path, planned: to, to, begun: null, duration: milliseconds ?? clamp(path.length * 760, 450, 2600) };
    },
    /** Stays where it is, whatever it was framed for. */
    hold: halt,
    /** Closes a share of the way to a moving point. */
    follow(east: number, north: number, share: number) {
      view = settle({ ...view, east: view.east + (east - view.east) * share, north: view.north + (north - view.north) * share });
    },
    pan(x: number, y: number) {
      halt();
      view = settle({ ...view, east: view.east - x / view.scale, north: view.north + y / view.scale });
    },
    /** Lets go of a drag at a speed in pixels per second. */
    release(x: number, y: number) { glide = { x: clamp(x, -2400, 2400), y: clamp(y, -2400, 2400) }; },
    /** Zooms about a point of the stage: at once for a pinch, eased for a wheel or a button. */
    zoom(factor: number, x = size.width / 2, y = size.height / 2, eased = true) {
      const from = zooming?.scale ?? view.scale;
      halt();
      const scale = clamp(from * factor, farthest(), Math.max(nearest(view), view.scale));
      if (eased) zooming = { scale, x, y };
      else zoomTo(scale, x, y);
    },
    /** Zooms at once to a nearness between 0 and 1. */
    approach(nearness: number) {
      halt();
      zoomTo(farthest() * (nearest(view) / farthest()) ** nearness, size.width / 2, size.height / 2);
    },
    /** Moves by one frame. */
    step(now: number, seconds: number) {
      if (flight) {
        flight.begun ??= now;
        const time = clamp((now - flight.begun) / flight.duration, 0, 1);
        const share = time < 0.5 ? 2 * time * time : 1 - 2 * (1 - time) ** 2;
        const { planned, to } = flight;
        const { east, north, scale } = flight.at(flight.length * share);
        // The path bends to its new end as it goes. A wide moment of it may not show what lies beyond the scroll.
        view = settle({ east: east + (to.east - planned.east) * share, north: north + (to.north - planned.north) * share, scale: scale * (to.scale / planned.scale) ** share });
        if (time < 1) return;
        view = to;
        flight = null;
      } else if (settling && goal) {
        const to = fitting(goal.bounds);
        const share = 1 - Math.exp(-seconds * 8);
        const near = Math.hypot(to.east - view.east, to.north - view.north) * view.scale < 0.3 && Math.abs(Math.log(to.scale / view.scale)) < 0.002;
        settling = !near;
        view = near ? to : settle({
          east: view.east + (to.east - view.east) * share,
          north: view.north + (to.north - view.north) * share,
          scale: view.scale * (to.scale / view.scale) ** share,
        });
      } else if (zooming) {
        const { scale, x, y } = zooming;
        zoomTo(view.scale * (scale / view.scale) ** (1 - Math.exp(-seconds * 11)), x, y);
        if (Math.abs(Math.log(scale / view.scale)) < 0.002 || view.scale >= nearest(view)) zooming = null;
      } else if (Math.hypot(glide.x, glide.y) > 4) {
        view = settle({ ...view, east: view.east - (glide.x * seconds) / view.scale, north: view.north + (glide.y * seconds) / view.scale });
        const slowed = Math.exp(-seconds * 4.2);
        glide = { x: glide.x * slowed, y: glide.y * slowed };
      }
    },
  };
}
export type Camera = ReturnType<typeof createCamera>;
