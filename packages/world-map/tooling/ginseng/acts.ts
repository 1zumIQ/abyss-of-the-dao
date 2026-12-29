import { inBetween, STANDING, type Arms, type Hand, type Pose, type Stand } from './root';

/** The keys of every movement, and how many drawings lie between each and the one before. */
type Key = readonly [change: Partial<Pose>, between?: number];
const pose = (change: Partial<Pose>, on: Pose = STANDING): Pose => ({ ...on, ...change });
/** The same to the other side. */
const mirrored = ({ crown, hip, belly, left, right, leftHand, rightHand, elbows, before, turn, ...rest }: Pose): Pose => {
  const over = ([x, y]: readonly [number, number]) => [-x, y] as const;
  return {
    ...rest, crown: over(crown), hip: over(hip), belly: -belly, left: over(right), right: over(left), leftHand: over(rightHand), rightHand: over(leftHand),
    elbows: [elbows[1], elbows[0]], before: [before[1], before[0]], turn: -turn,
  };
};
/** Keys that all start out from the same pose. In-betweens slow down into a key, as a hand draws them. */
function run(base: Partial<Pose>, ...keys: readonly Key[]): Pose[] {
  const all: Pose[] = [];
  let last: Pose | undefined;
  for (const [change, between = 0] of keys) {
    const key = pose(change, pose(base));
    for (let i = 1; last && i <= between; i++) {
      const t = i / (between + 1);
      all.push(inBetween(last, key, t * (1.35 - .35 * t)));
    }
    all.push(key);
    last = key;
  }
  return all;
}

const GLAD = { mouth: [.5, .3, 1] as const, blush: .75 };
const BEAMS = { mouth: [.66, .44, 1] as const, laugh: 1, blush: .85 };
const [WIDE, UPWARDS, FORTH] = [
  { leftHand: [-.95, .25], rightHand: [.95, .25], elbows: [.12, .12] }, { leftHand: [-.62, .98], rightHand: [.62, .98], elbows: [.22, .22] },
  { leftHand: [.5, -.5], rightHand: [-.5, -.5], elbows: [-.34, -.34] },
] as const satisfies readonly Partial<Pose>[];
/** With all that it has got, to whoever is up there. Its mouth stays shut, or it would look as if it bit into what it holds out. */
const OFFERS = { mouth: [.6, .05, 1] as const, laugh: 1, blush: 1 };
const LOOKS_UP = { nod: 1.45, crown: [0, 3.1] } as const;

/** Everything that the root is ever seen to do, in the order of its sheet. */
export const RUNS = {
  /** Out of the ground like a cork, down again, and shaken into place with its eyes still shut. */
  spring: run({ tight: 1 },
    [{ crown: [0, 3.55], hip: [0, .8], leftHand: [-.3, -.95], rightHand: [.3, -.95], elbows: [.05, .05], left: [-.2, .05], right: [.2, .05], mouth: [.3, .02, -.3] }],
    [{ ...UPWARDS, crown: [0, 3.2], hip: [0, .72], left: [-.62, .2], right: [.62, .26], mouth: [.6, .4, 1] }, 1],
    [{ ...WIDE, crown: [0, 3.15], hip: [0, .7], left: [-.4, .04], right: [.4, 0], mouth: [.5, .3, .8] }, 1],
    [{ crown: [0, 2.2], hip: [0, .42], left: [-.7, .02], right: [.7, .02], leftHand: [-.95, -.35], rightHand: [.95, -.35], mouth: [.4, .1, -.4] }],
    [{ crown: [0, 3.25], hip: [0, .68], leftHand: [-.75, -.2], rightHand: [.75, -.2], mouth: [.34, .04, .1] }, 1],
    [{ mouth: [.3, .03, .1] }, 1]),
  /** The light is strong down here for somebody who has long been under a stone. */
  blink: run({ mouth: [.28, .03, .1] },
    [{ tight: 1, rightHand: [-.36, .52], elbows: [.18, .5] }],
    [{ open: .3, rightHand: [-.2, .62], elbows: [.18, .5], brow: -.4 }, 1],
    [{ open: 1.05, rightHand: [.42, .02], elbows: [.18, .4] }, 1],
    [{ open: 1.1, mouth: [.22, .03, 0] }]),
  /** It looks up, and the stone is gone from above it. */
  wonder: run({ open: 1.15 },
    [{ nod: .7, mouth: [.22, .1, 0] }],
    [{ ...LOOKS_UP, open: 1.25, mouth: [.26, .26, 0], leftHand: [-.62, -.45], rightHand: [.62, -.45] }, 1],
    [{ ...LOOKS_UP, open: 1.3, mouth: [.3, .34, 0], leftHand: [.2, .3], rightHand: [-.2, .3], elbows: [.5, .5], blush: .75 }, 1]),
  /** Somebody has saved it! It gathers itself, and then all of it opens. */
  saved: run({ open: 1.25 },
    [{ nod: .3, mouth: [.24, .2, 0], leftHand: [.2, .3], rightHand: [-.2, .3], elbows: [.5, .5] }],
    [{ crown: [0, 2.72], hip: [0, .56], mouth: [.4, .04, 1], leftHand: [.42, .12], rightHand: [-.42, .12], elbows: [.55, .55], blush: .8 }, 1],
    [{ ...BEAMS, ...WIDE, leftHand: [-.92, .55], rightHand: [.92, .55], crown: [0, 3.3], hip: [0, .7] }, 1],
    [{ ...GLAD, ...WIDE, crown: [0, 3], open: 1.1 }, 2]),
  /** A look aside, a rummage behind its back, and there it is. */
  berry: run({ open: 1.05, blush: .75 },
    [{ turn: -.3, mouth: [.44, .04, 1], rightHand: [-.2, -.62], leftHand: [-.55, -.55], before: [1, 0], crown: [-.06, 3] }],
    [{ turn: -.55, mouth: [.4, .04, 1], leftHand: [.35, -.5], rightHand: [-.55, -.5], before: [0, 0], crown: [-.12, 2.94], open: .8 }, 1],
    [{ turn: 0, leftHand: [.28, -.44], rightHand: [-.28, -.44], elbows: [.4, .4], mouth: [.44, .05, 1], crown: [0, 2.8], hip: [0, .56], nod: -.4 }, 1],
    [{ ...OFFERS, leftHand: [.3, -.36], rightHand: [-.3, -.36], elbows: [.46, .46], crown: [0, 2.9], hip: [0, .6], nod: .3 }, 1],
    [{ ...OFFERS, leftHand: [.34, -.2], rightHand: [-.34, -.2], elbows: [.44, .44], crown: [0, 3.2], hip: [0, .7], left: [-.44, .03], right: [.44, .03], nod: .6 }, 1]),
  /** Down it goes, and off with it over the pebbles. */
  toss: run({ open: 1.1, blush: .75 },
    [{ mouth: [.4, .05, 1], turn: -.3, crown: [-.26, 2.5], hip: [-.05, .48], belly: -.05, leftHand: [-.06, -.72], rightHand: [-1.02, -.56], elbows: [.1, -.1] }],
    [{ turn: .42, crown: [.24, 3.3], hip: [0, .7], leftHand: [1.42, -.12], rightHand: [.72, .34], elbows: [-.12, .12], mouth: [.5, .3, .9] }, 1],
    [{ turn: .5, crown: [.2, 3.15], leftHand: [1.3, -.02], rightHand: [.8, .5], elbows: [-.1, .12], mouth: [.46, .24, .9] }],
    [{ turn: .72, nod: -.25, crown: [.1, 3], leftHand: [.86, -.3], rightHand: [.42, -.4], elbows: [-.2, .2], mouth: [.42, .05, 1] }, 2],
    [{ ...GLAD, turn: .1 }, 2]),
  /** From one foot to the other. This is what it comes back to for as long as the stone is held. */
  sway: run({ ...GLAD, open: 1.05 },
    [{ crown: [-.2, 3], hip: [-.08, .62], belly: .03, leftHand: [-.86, .02], rightHand: [.8, .3], elbows: [.14, .14] }],
    [{ crown: [-.06, 2.86], hip: [-.02, .56], leftHand: [-.84, .12], rightHand: [.84, .12], elbows: [.18, .18] }, 1],
    [{ crown: [.2, 3], hip: [.08, .62], belly: -.03, leftHand: [-.8, .3], rightHand: [.86, .02], elbows: [.14, .14] }, 1],
    [{ crown: [.06, 2.86], hip: [.02, .56], leftHand: [-.84, .12], rightHand: [.84, .12], elbows: [.18, .18] }, 1],
    [{ crown: [-.1, 2.96], hip: [-.05, .6], leftHand: [-.85, .06], rightHand: [.82, .24], elbows: [.14, .14] }]),
  /** Two feet off the ground. */
  hop: run(BEAMS,
    [{ crown: [0, 2.42], hip: [0, .46], left: [-.6, .02], right: [.6, .02], leftHand: [-.6, -.55], rightHand: [.6, -.55] }],
    [{ ...UPWARDS, crown: [0, 3.5], hip: [0, .78], left: [-.32, .02], right: [.32, .02] }, 1],
    [{ ...UPWARDS, crown: [0, 3.1], hip: [0, .72], left: [-.66, .3], right: [.62, .2], leftHand: [-.72, .92], rightHand: [.72, .92] }, 1],
    [{ ...WIDE, crown: [0, 3.2], hip: [0, .72], left: [-.4, .04], right: [.4, 0], leftHand: [-.85, .6], rightHand: [.85, .6] }, 1],
    [{ crown: [0, 2.36], hip: [0, .44], left: [-.64, .02], right: [.64, .02], leftHand: [-.9, -.1], rightHand: [.9, -.1] }]),
  /** To whoever it is up there. */
  wave: run({ ...GLAD, open: 1.05 },
    [{ rightHand: [.8, .4], crown: [-.05, 3.02] }],
    [{ rightHand: [.5, 1.08], crown: [-.12, 3.05], elbows: [.18, .1] }, 1],
    [{ ...BEAMS, rightHand: [.95, .82], crown: [-.1, 3.05], elbows: [.18, .12] }, 1],
    [{ ...BEAMS, rightHand: [.52, 1.06], crown: [-.14, 3.05], elbows: [.18, .1] }, 1]),
  /** Both hands together and all the way down, as one thanks a benefactor. */
  bow: run({ mouth: [.4, .04, 1], blush: .75 },
    [{ leftHand: [.54, -.68], rightHand: [-.54, -.66], elbows: [-.3, -.3], nod: .1 }],
    [{ leftHand: [.62, -.22], rightHand: [-.62, -.2], elbows: [-.42, -.42], nod: .3, crown: [0, 3.12], open: .9 }, 1],
    [{ leftHand: [.62, -.42], rightHand: [-.62, -.4], elbows: [-.34, -.34], nod: -1.5, crown: [0, 2.12], hip: [0, .66], open: .1 }, 2],
    [{ leftHand: [.6, -.38], rightHand: [-.6, -.36], elbows: [-.38, -.38], nod: 0, crown: [0, 3], laugh: 1, mouth: [.5, .28, 1] }, 1]),
  /** Once about itself. */
  spin: run({ ...WIDE, ...BEAMS, crown: [0, 3.12] },
    [{ turn: .5, crown: [.05, 3.1] }], [{ turn: 1, crown: [.08, 3.14] }], [{ turn: 1.5 }], [{ turn: 2, crown: [0, 3.16] }], [{ turn: 2.5 }], [{ turn: 3, crown: [-.08, 3.14] }], [{ turn: 3.5, crown: [-.05, 3.1] }]),
  /** It has just time to understand. Why would you… */
  caught: run({ blush: .4 },
    [{ ...LOOKS_UP, crown: [0, 3.28], hip: [0, .68], open: 1.5, mouth: [.24, .2, 0], leftHand: [-.62, .3], rightHand: [.62, .3], elbows: [.42, .42], brow: -.9 }],
    [{ crown: [0, 2.5], hip: [0, .52], tight: 1, mouth: [.44, .12, -.8], leftHand: [-.1, .85], rightHand: [.1, .85], elbows: [.42, .42] }],
    [{ crown: [0, 1.95], hip: [0, .42], tight: 1, mouth: [.5, .1, -.9], left: [-.7, .02], right: [.7, .02], leftHand: [.3, .8], rightHand: [-.3, .8], elbows: [.5, .5] }]),

  /** The second time: what is seen of it over the edge of its hollow. Dazed, to the left, to the right, up, and at us. */
  peek: run({ leftHand: [-.12, -.6], rightHand: [.12, -.6], elbows: [.15, .15], brow: -.6, blush: .45, mouth: [.26, .03, -.5] },
    [{ open: .32, crown: [.05, 3] }],
    [{ open: .5, turn: -.42, crown: [-.05, 3] }, 1],
    [{ open: .7, turn: .42, crown: [.05, 3] }, 2],
    [{ open: 1.15, nod: 1.35, turn: .05, crown: [0, 3.08] }, 1],
    [{ tight: 1, crown: [0, 2.7] }],
    [{ open: 1.15, nod: .1, brow: -.95 }, 1],
    [{ open: 1.1, nod: .1, brow: -.5, mouth: [.4, .04, .7], blush: .7 }, 1]),
  climb: run({ mouth: [.36, .04, .5], brow: -.3 },
    [{ crown: [0, 2.8], hip: [0, .6], leftHand: [-.35, -.3], rightHand: [.35, -.3], elbows: [.5, .5] }],
    [{ crown: [.12, 2.9], hip: [.05, .7], left: [-.75, .45], right: [.4, .02], leftHand: [-.55, -.6], rightHand: [.5, -.55], elbows: [.4, .3], tight: 1 }, 1],
    [{ crown: [0, 3.02], open: 1.05 }, 1]),
  /** One should not touch it. */
  ouch: run({ open: 1.05, brow: -.4, mouth: [.32, .04, .3] },
    [{ rightHand: [-.1, .92], elbows: [.18, .62], nod: .3 }],
    [{ rightHand: [-.42, 1.2], elbows: [.18, .6], tight: 1, crown: [-.08, 2.72], mouth: [.46, .14, -.8], leftHand: [-.55, -.35] }, 1],
    [{ rightHand: [.25, .5], elbows: [.18, .5], open: .8, mouth: [.4, .04, -.1], brow: -.7 }, 1],
    [{ ...GLAD, brow: -.45 }, 1]),
  /** Only to make sure that nothing is coming down. */
  glance: run({ ...GLAD, open: 1.05, leftHand: [-.6, -.4], rightHand: [.6, -.4] },
    [{ mouth: [.36, .04, .6] }],
    [{ ...LOOKS_UP, nod: 1.2, open: 1.05, brow: -.5, mouth: [.3, .03, -.1] }, 1],
    [{ laugh: 1, mouth: [.52, .28, 1] }, 1]),

  /** The third time it has something on its head. Both hands to the rim, up with it, and a very knowing face. */
  helmet: run({ blush: .5 },
    [{ leftHand: [-.12, .72], rightHand: [.12, .72], elbows: [.5, .5], open: .9, mouth: [.3, .03, 0] }],
    [{ leftHand: [-.1, .98], rightHand: [.1, .98], elbows: [.46, .46], open: 1.1, crown: [0, 3.12], nod: .2, mouth: [.4, .04, .7] }, 1],
    [{ mouth: [.56, .05, 1], open: .75, brow: .35, nod: .15, leftHand: [-.62, -.5], rightHand: [.62, -.5] }, 2]),
  knock: run({ mouth: [.52, .05, 1], open: .8, brow: .3 },
    [{ rightHand: [.3, .86], elbows: [.18, .34] }],
    [{ rightHand: [.02, 1], elbows: [.18, .5], crown: [-.04, 3], open: .3 }],
    [{ rightHand: [.34, .84], elbows: [.18, .34], crown: [.02, 3.04] }]),
  /** Fists on its hips, rocking on its heels. */
  proud: run({ leftHand: [.02, -.46], rightHand: [-.02, -.46], elbows: [-.62, -.62], mouth: [.52, .05, 1], open: .1, nod: .5, brow: .25 },
    [{ crown: [0, 3.02] }],
    [{ crown: [-.1, 3.14], hip: [0, .66] }, 1],
    [{ crown: [.06, 3], open: .7 }, 1]),
  brace: run({ blush: .6 },
    [{ ...LOOKS_UP, nod: 1.1, open: 1, brow: .5, mouth: [.54, .05, 1] }],
    [{ crown: [0, 2.62], hip: [0, .5], left: [-.74, .02], right: [.74, .02], leftHand: [-.5, -.5], rightHand: [.5, -.5], elbows: [.36, .36], tight: 1, mouth: [.54, .14, -.2] }],
    [{ crown: [.07, 2.58], hip: [-.03, .5], left: [-.74, .02], right: [.74, .02], leftHand: [-.54, -.42], rightHand: [.5, -.56], elbows: [.36, .36], tight: 1, mouth: [.6, .16, -.3] }],
    [{ crown: [-.07, 2.58], hip: [.03, .5], left: [-.74, .02], right: [.74, .02], leftHand: [-.48, -.56], rightHand: [.56, -.42], elbows: [.36, .36], tight: 1, mouth: [.48, .12, -.3] }]),
  /** It held! */
  relief: run({ open: 1.15, blush: .7 },
    [{ crown: [0, 2.7], hip: [0, .54], open: .4, mouth: [.4, .05, -.2], leftHand: [-.55, -.45], rightHand: [.55, -.45] }],
    [{ crown: [0, 2.9], open: 1.25, mouth: [.3, .05, .2], nod: .2 }, 1],
    [{ ...BEAMS, ...UPWARDS, crown: [0, 3.2], leftHand: [-.85, .75], rightHand: [.85, .75] }, 1]),
  /** Something slides. */
  slip: run({ open: 1.35, mouth: [.24, .14, 0], blush: .5 },
    [{ ...WIDE, turn: .35, leftHand: [-.75, .35], rightHand: [.75, .35] }],
    [{ turn: .7, nod: .3, crown: [.12, 3], leftHand: [-.6, -.2], rightHand: [.6, -.1] }, 1],
    [{ turn: .1, open: .8, mouth: [.36, .02, -.3], brow: -.5, leftHand: [-.5, -.66], rightHand: [.5, -.66] }, 1],
    [{ ...LOOKS_UP, open: 1.2, mouth: [.28, .02, -.6], brow: -.8, leftHand: [-.45, -.7], rightHand: [.45, -.7] }]).map(mirrored),

  /** The fourth time it has thought about it. One moment, please. */
  wait: run({ brow: .5, mouth: [.32, .03, -.2], open: 1 },
    [{ rightHand: [.2, .1], elbows: [.18, .4] }],
    [{ rightHand: [.42, .62], elbows: [.18, .22], crown: [-.05, 3.08], nod: .1 }, 1]),
  /** Down to its side, where the pot lies, and up with it. */
  fetch: run({ brow: .3, mouth: [.3, .03, .1], open: .9, before: [1, 1] },
    [{ turn: .55, crown: [.3, 2.7], hip: [.05, .56], leftHand: [.55, -.55], rightHand: [.6, -.62], nod: -.5 }],
    [{ turn: .7, crown: [.72, 2.32], hip: [.12, .52], left: [-.62, .02], belly: .05, leftHand: [.78, -.72], rightHand: [.52, -.78], nod: -.8 }, 1],
    [{ turn: .3, crown: [-.06, 2.8], hip: [0, .56], ...FORTH, leftHand: [.3, -.42], rightHand: [-.3, -.42] }, 1]).map(mirrored),
  /** Out from behind its back, over the tongue, and on it goes. */
  charm: run({ open: 1, blush: .6, leftHand: [.3, -.5] },
    [{ rightHand: [.35, .62], elbows: [-.3, .3], mouth: [.4, .05, 1] }],
    [{ rightHand: [-.42, .42], elbows: [-.3, .62], mouth: [.3, .22, .2], tight: 1, nod: .25 }, 1],
    [{ rightHand: [.5, .8], elbows: [-.3, .2], brow: .7, mouth: [.44, .05, 1], crown: [0, 3.1] }],
    [{ rightHand: [-.3, -.12], elbows: [-.3, .4], brow: .7, mouth: [.5, .2, .4], crown: [0, 2.6], hip: [0, .52], nod: -.5 }],
    [{ rightHand: [-.22, .04], elbows: [-.3, .4], mouth: [.5, .05, 1], crown: [0, 3], open: .8 }]),
  don: run({ open: 1, mouth: [.4, .04, .6], brow: .2 },
    [{ leftHand: [.05, .3], rightHand: [-.05, .3], elbows: [.5, .5] }],
    [{ leftHand: [-.08, 1.22], rightHand: [.08, 1.22], elbows: [.34, .34], crown: [0, 3.05], nod: .8 }, 1],
    [{ leftHand: [-.14, .92], rightHand: [.14, .92], elbows: [.46, .46], crown: [0, 2.8], tight: 1 }, 1]),
  /** Arms crossed. Whenever you like. */
  dare: run({ leftHand: [1.02, -.42], rightHand: [-.98, -.5], elbows: [-.42, -.42], mouth: [.5, .05, 1], brow: .45 },
    [{ open: .1, nod: .3, crown: [0, 3.04] }],
    [{ open: .1, nod: .3, crown: [.04, 3], right: [.56, .16] }, 1],
    [{ open: .85, nod: .8, crown: [-.04, 3.08] }, 1]),
  launched: run({ blush: .6 },
    [{ crown: [0, 2.35], hip: [0, .44], tight: 1, left: [-.7, .02], right: [.7, .02], leftHand: [-.7, -.3], rightHand: [.7, -.3], mouth: [.5, .12, -.3] }],
    [{ ...LOOKS_UP, crown: [0, 3.3], open: 1.35, mouth: [.4, .3, .4], leftHand: [-.75, .1], rightHand: [.75, .1] }, 1],
    [{ ...LOOKS_UP, turn: .2, open: 1.05, mouth: [.44, .22, .8], rightHand: [-.36, 1.06], elbows: [.18, .5] }, 1]),
  /** That is that. */
  dusted: run({ mouth: [.52, .05, 1], open: .1, nod: .4 },
    [{ leftHand: [.62, -.22], rightHand: [-.62, -.5], elbows: [-.46, -.46] }],
    [{ leftHand: [.62, -.5], rightHand: [-.62, -.22], elbows: [-.46, -.46] }],
    [{ leftHand: [.62, -.2], rightHand: [-.62, -.52], elbows: [-.46, -.46], crown: [.04, 3.05] }]),
  /** It gets dark. */
  shadow: run({ leftHand: [.02, -.46], rightHand: [-.02, -.46], elbows: [-.62, -.62] },
    [{ mouth: [.44, .04, .6], open: 1.1 }],
    [{ mouth: [.3, .03, -.1], open: 1.3, turn: -.25, crown: [-.03, 3.04] }, 1],
    [{ ...LOOKS_UP, open: 1.45, mouth: [.28, .03, -.6], brow: -.8, leftHand: [-.4, -.7], rightHand: [.4, -.7], elbows: [.12, .12] }, 1]),
} as const;
export type RunName = keyof typeof RUNS;

/** The pot as it stands before its feet, bottom up. */
const STANDS: Stand = [.04, .46, .06];
/** Both hands take hold of the pot by the near edge of its mouth, and carry it. */
function lifted(pot: Stand): Arms {
  const [x, y, lean] = pot;
  const at = (u: number, v: number, way: number): Hand => [x + u * Math.cos(lean) - v * Math.sin(lean), y + u * Math.sin(lean) + v * Math.cos(lean), way];
  return { pot, hands: [at(-1, -.7, 80), at(1, -.7, 100)] };
}
/** One hand lies on the pot and holds it. The other has the paper between its rootlets, or presses it on. */
const writes = (right: Hand, paper?: Stand): Arms => ({
  pot: STANDS, hands: [[-1.1, 1.62, -48], right],
  ...(paper ? { paper } : { paper: [right[0] + .22 * Math.cos(right[2] * Math.PI / 180), right[1] + .22 * Math.sin(right[2] * Math.PI / 180), -.14], pinches: true }),
});
const STUCK: Stand = [.06, 1.48, .06];
const each = (from: number, count: number, arms: Arms) => Object.fromEntries(Array.from({ length: count }, (_, i) => [from + i, arms]));
/** What the arms do in the drawings for which they were painted later, by the number of the drawing in its run. */
export const LATER: Partial<Readonly<Record<RunName, Readonly<Record<number, Arms>>>>> = {
  berry: each(3, 6, { berry: [0, 0] }),
  toss: { 0: { berry: [0, 0] }, 1: { berry: [.04, -.25] } },
  dare: each(0, 5, { folded: true }),
  charm: {
    0: writes([1.13, 2.86, 238]), 1: writes([.85, 2.68, 236]), 2: writes([.64, 2.5, 234]), 3: writes([1.24, 2.98, 240]),
    4: writes([.5, 1.3, 206, 1.24, 1.56], STUCK), 5: writes([.52, 1.6, 226, 1.27, 1.78], STUCK),
  },
  don: { 1: lifted([0, 2.1, .08]), 2: lifted([0, 3.6, .1]), 3: lifted([0, 3.37, .1]), 4: lifted([0, 3.27, .1]) },
};
