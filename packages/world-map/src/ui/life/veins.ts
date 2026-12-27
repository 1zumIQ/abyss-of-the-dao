import type { Extent } from '@daoyuan/world-map/atlas';
import { VEIN_PASSES, VEINS } from '../art/veins';
import { smooth } from '../math';

/** Seconds from the press. The light reaches the walls before the nine currents meet beneath the palace. */
export const VEIN_TIME = {
  dusk: .65, dark: 2.4, rise: 2.6, gates: 6.3, beat: 8.1, lit: 8.62, sink: 9.4, clear: 12.2, end: 13.9,
} as const;

/** One pass glimmers at a time. Zero leaves the pass dark. */
export function veinHintAt(clock: number, row: number) {
  const interval = 11;
  const age = (clock % interval) / 3.8;
  return age < 1 && Math.floor(clock / interval) % VEIN_PASSES.length === row ? age : 0;
}

/** Stay close for the last lamps, draw back to the headwaters, then follow the light home. */
function veinViewAt(since: number) {
  const { dark, gates, sink } = VEIN_TIME;
  const { bounds: near, body: far, place } = VEINS;
  const wide = smooth((since - dark + .24) / 1.72) * smooth((sink - since) / (sink - gates - .52));
  const edge = (i: number) => near[i] + (far[i] - near[i]) * wide;
  const bounds: Extent = wide === 0 ? near : wide === 1 ? far : [edge(0), edge(1), edge(2), edge(3)];
  return { bounds, behind: place };
}

export const VEINS_COURSE = {
  lasts: () => VEIN_TIME.end, shot: { view: veinViewAt, enters: 1.36, leaves: VEIN_TIME.end - VEIN_TIME.clear },
} as const;
