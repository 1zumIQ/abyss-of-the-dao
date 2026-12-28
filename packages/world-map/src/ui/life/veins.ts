import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { VEIN_PASSES, VEIN_RIDGES, VEINS } from '../art/veins';
import { clamp, smooth } from '../math';
import type { Press } from './interaction';

/** The scene clock at the last touch of each ridge. */
export type LitVeins = ReadonlyMap<number, number>;
export const VEINS_TO_WAKE = 3;

/** The nearest exposed crest. A finger may reach a little beyond the seam. */
export function veinAt([east, north]: Point, room = 0): number {
  let [hit, nearest] = [-1, (17 + room) ** 2];
  for (const [index, { x, y, dx, dy }] of VEIN_RIDGES.entries()) {
    const t = clamp(((east - x) * dx + (north - y) * dy) / (dx * dx + dy * dy));
    const away = (east - x - t * dx) ** 2 + (north - y - t * dy) ** 2;
    if (away < nearest) [hit, nearest] = [index, away];
  }
  return hit;
}

/** Seconds from the press. The light reaches the walls before the nine currents meet beneath the palace. */
export const VEIN_TIME = {
  dusk: .65, dark: 2.4, rise: 2.6, gates: 6.3, beat: 8.1, lit: 8.62, sink: 9.4, clear: 12.2, end: 13.9,
} as const;

/** At rest only the two passes glimmer. After a touch the other crests answer in turn. */
export function veinHintAt(clock: number, index: number, seeking: boolean) {
  const turn = seeking ? index : VEIN_RIDGES[index].row;
  if (turn === undefined) return 0;
  const step = seeking ? .64 : 11;
  const round = step * (seeking ? VEIN_RIDGES.length : VEIN_PASSES.length);
  const age = ((clock + round - step * turn) % round) / (seeking ? 2 : 3.8);
  return age < 1 ? age : 0;
}

/** Stay close for the last lamps, draw back to the headwaters, then follow the light home. */
function veinViewAt(since: number) {
  const { dark, gates, sink } = VEIN_TIME;
  const near: Extent = [-198, -386, 183, -106];
  const far = VEINS.body;
  const wide = smooth((since - dark + .24) / 1.72) * smooth((sink - since) / (sink - gates - .52));
  const edge = (i: number) => near[i] + (far[i] - near[i]) * wide;
  const bounds: Extent = wide === 0 ? near : wide === 1 ? far : [edge(0), edge(1), edge(2), edge(3)];
  return { bounds, behind: 'luoyang' };
}

const VEINS_COURSE = {
  lasts: () => VEIN_TIME.end, shot: { view: veinViewAt, enters: 1.36, leaves: VEIN_TIME.end - VEIN_TIME.clear },
} as const;

/** Another touch of a crest refreshes its light. Only the third distinct crest takes the camera. */
export function createRidges() {
  let lit: LitVeins | undefined;
  return {
    lights: () => lit,
    taps: 'repeat' as const,
    part: (spot: Point, _scale: number, room: number) => veinAt(spot, room),
    press({ part, clock, since }: Pick<Press, 'part' | 'clock' | 'since'>) {
      if (since !== undefined) return false;
      lit = new Map(lit).set(part, clock);
      return lit.size >= VEINS_TO_WAKE;
    },
    course: {
      ...VEINS_COURSE,
      end(since: number) {
        // If the shot never began, only the last ridge needs another touch.
        lit = !since && lit ? new Map([...lit].slice(0, -1)) : undefined;
      },
    },
  };
}
