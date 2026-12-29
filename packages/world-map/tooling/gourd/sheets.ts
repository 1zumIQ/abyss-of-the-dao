/** The size of a sheet that the painter gets, in pixels. */
export const SHEET = [2496, 1664] as const;
/** How the drawings lie on it: its columns and rows, the spot on the ground in each cell and how many pixels make a map unit. */
type Lies = Readonly<{ grid: readonly [columns: number, rows: number]; place: readonly [x: number, y: number]; unit: number }>;
const TWENTY: Lies = { grid: [5, 4], place: [226, 354], unit: 122 };
/** For a painter whose pictures are half as large. */
const SIX: Lies = { grid: [3, 2], place: [377, 660], unit: 203 };
const LIES: Readonly<Record<string, Lies>> = { throws: SIX, drags: SIX, tears: SIX };
export const liesOf = (sheet: string) => LIES[sheet] ?? TWENTY;

/** The drawings of each sheet in reading order: a run, and from where to where it is taken. Every movement stays on one sheet, for the hand of a painter changes a little from one to the next. */
export const SHEETS: Readonly<Record<string, readonly (readonly [run: string, from: number, to: number])[]>> = {
  waits: [['idle', 0, 11], ['heed', 0, 2], ['caught', 0, 4]],
  bait: [['idle', 0, 0], ['reach', 0, 5], ['freeze', 0, 5], ['curious', 0, 6]],
  leaps: [['tumble', 0, 7], ['joy', 0, 7], ['idea', 0, 3]],
  lands: [['thud', 0, 4], ['dizzy', 0, 8], ['leap', 0, 5]],
  turns: [['regard', 0, 7], ['swing', 0, 7], ['fire', 0, 3]],
  aims: [['pin', 0, 5], ['aim', 0, 5], ['plop', 0, 2], ['back', 0, 4]],
  watches: [['watch', 0, 0], ['watch', 0, 9], ['joy', 5, 7], ['proud', 0, 3], ['idea', 0, 1]],
  trophies: [['doff', 0, 6], ['sling', 0, 6], ['don', 0, 5]],
  strolls: [['stroll', 0, 11], ['held', 0, 2], ['compose', 0, 4]],
  throws: [['fling', 0, 5]],
  drags: [['fling', 6, 7], ['drag', 0, 3]],
  tears: [['drag', 4, 9]],
};

/** Which of its drawings the map shows of a run, where that is not all of them, or one of another run. The scene was painted at half its pace first, and what then only slowed it down was left out. */
export const KEPT: Readonly<Record<string, readonly (number | readonly [run: string, drawing: number])[]>> = {
  reach: [0, 1, 2, 3, 5], freeze: [1, 2, 4], curious: [1], thud: [0, 2], dizzy: [0, 2, 8], regard: [1, 2, 4, 5, 6], idea: [1, 2, 3], pin: [1, 3, 5], swing: [0, 1, 3, 5, 7], aim: [1, 2, 4, 5],
  joy: [0, 1, 2, 3, 4], doff: [1, 3, 5, 6], sling: [1, 2, 3, 5], don: [0, 1, ['proud', 1], 2], stroll: [0, 2, 4, 6, 8, 10], compose: [0, 2, 4],
};
