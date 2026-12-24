import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { FINEST_LEVEL, scaleOf, SCROLL, tileAt, WHOLE_LEVEL } from '../art/index';
import type { View } from '../render/look';

type Size = Readonly<{ width: number; height: number }>;

/** The mortal world, which the map opens on. */
export const WORLD: Extent = [-4560, -5080, 6060, 4660];
/** The immortal realm above it. */
export const HEAVEN: Extent = [-5300, 6700, 6780, 12_600];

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
  let goal: Readonly<{ bounds: Extent }> | null = { bounds: WORLD };
  let flight: (ReturnType<typeof flightPath> & { begun: number | null; duration: number }) | null = null;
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
    const fit = Math.min(size.width / (east - west), size.height / (north - south));
    // On a tall stage a little of the sides gives way so the scroll fills its height.
    const filled = Math.min(size.height / (SCROLL[3] - SCROLL[1]), fit * 1.12);
    return settle({ east: (west + east) / 2, north: (south + north) / 2, scale: Math.max(fit, filled) }, 0);
  };
  const halt = () => { flight = null; zooming = null; glide = { x: 0, y: 0 }; goal = null; };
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
    /** Whether anything still moves on its own. */
    get moving() { return flight !== null || zooming !== null || Math.hypot(glide.x, glide.y) > 4; },
    /** Keeps what the reader framed when the stage changes size. */
    resize(next: Size) {
      size = next;
      view = goal && !flight ? fitting(goal.bounds) : settle(view);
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
      flight = { ...path, begun: null, duration: milliseconds ?? clamp(path.length * 760, 450, 2600) };
    },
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
    /** Moves by one frame. */
    step(now: number, seconds: number) {
      if (flight) {
        flight.begun ??= now;
        const time = clamp((now - flight.begun) / flight.duration, 0, 1);
        // A wide moment of the path may not show what lies beyond the scroll.
        view = settle(flight.at(flight.length * (time < 0.5 ? 2 * time * time : 1 - 2 * (1 - time) ** 2)));
        if (time === 1) flight = null;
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
