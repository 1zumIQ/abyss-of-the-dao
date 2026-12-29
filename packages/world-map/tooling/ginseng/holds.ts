import { ROOT_SHEET } from '@daoyuan/world-map/ui/tooling';
import { LATER, RUNS, type RunName } from './acts';
import { bodyOf } from './root';

/** What other drawings hold on to in every drawing of the root, one after the other as they lie on its two sheets. */
export function holds(): readonly (readonly number[])[] {
  const { grid: [columns, rows], runs } = ROOT_SHEET;
  const all: number[][] = Array.from({ length: columns * rows * 2 }, () => [0, 0, 0, 0, 0, 0, 0]);
  for (const [name, { from, count }] of Object.entries(runs)) {
    if (!(name in RUNS)) continue;
    const poses = RUNS[name as RunName];
    if (poses.length !== count) throw new Error(`${name} has ${poses.length} drawings and not ${count}`);
    poses.forEach((pose, i) => {
      const { crown, lean, palm, hand } = bodyOf(pose, LATER[name as RunName]?.[i]);
      // A nought has no sign in the file.
      all[from + i] = [...crown, lean, ...palm, ...hand].map((value) => Math.round(value * 100) + 0);
    });
  }
  return all;
}
