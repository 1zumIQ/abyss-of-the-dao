import { mix, smooth } from '@daoyuan/world-map/ui/tooling';

/**
 * The root as a soft body that can take any pose. It is measured in map units from the spot between its feet, to the right and up.
 * Between two poses every number goes its own way, so an in-between is a drawing of its own and nothing is bent or faded.
 */
export type Pose = Readonly<{
  /** Where its body ends above and below, and how far its belly swings out of the line between them. */
  crown: Spot; hip: Spot; belly: number;
  /** The soles, and the ends of its arms as they reach from the shoulders. The left ones are those at our left. */
  left: Spot; right: Spot; leftHand: Spot; rightHand: Spot;
  /** How far each elbow stands out, and whether the arm lies before the body. */
  elbows: Spot; before: Spot;
  /** Which way it faces: 0 is towards us, a quarter turn to our right is 1, and 2 is away from us. And how far it looks up, or down below 0. */
  turn: number; nod: number;
  /** How wide its eyes are open, whether they are pressed shut, and whether they laugh. */
  open: number; tight: number; laugh: number;
  /** How wide the mouth is, how far it is open, and which way it curves. */
  mouth: readonly [wide: number, open: number, curve: number];
  /** How its brows stand: above 0 they are cross, below 0 they are sorry. */
  brow: number; blush: number;
}>;
type Spot = readonly [x: number, y: number];

export const STANDING: Pose = {
  crown: [0, 3.05], hip: [0, .62], belly: 0, left: [-.5, .02], right: [.5, .02], leftHand: [-.52, -.62], rightHand: [.52, -.62], elbows: [.18, .18], before: [1, 1],
  turn: 0, nod: 0, open: 1, tight: 0, laugh: 0, mouth: [.42, .04, .8], brow: 0, blush: .55,
};

/** A hand by its wrist, and which way its rootlets go from there, in degrees to the left of our right. An arm that comes over the edge of the pot has its elbow at a spot of its own. */
export type Hand = readonly [x: number, y: number, way: number, ...elbow: readonly number[]];
/** The pot by the middle of its mouth, or a strip of paper by that of its upper edge, and how far it leans to the left. Neither is painted here, so it is only a flat blue shape. */
export type Stand = readonly [x: number, y: number, lean: number];
/**
 * What the arms do in the drawings for which they were painted later. Both hands close round a berry, which is so far from the spot at which they would meet. Or the arms are
 * folded. Or each hand is where it is needed: `pinches` is said of a right one that has the paper between its rootlets.
 */
export type Arms = Readonly<{ berry: Spot } | { folded: true } | { hands: readonly [left: Hand, right: Hand]; pot?: Stand; paper?: Stand; pinches?: true }>;

/** What other drawings hold on to: where the leaves grow and which way they point, where both hands meet, and where the right one is. */
export type Holds = Readonly<{ crown: Spot; lean: number; palm: Spot; hand: Spot }>;

/** The trunk is a big egg for the belly and a smaller one for the head that melt into each other: where on the way from the hip to the crown each has its middle, and half its width and height. */
const [BELLY, HEAD] = [{ at: .335, wide: 1.05, high: .95 }, { at: .7, wide: .87, high: .76 }] as const;
/** From the hip to the crown while nothing presses or pulls it, and how flat the trunk is from front to back. */
const [TALL, DEEP] = [2.43, .92];

const add = ([x, y]: Spot, [u, v]: Spot, by = 1): Spot => [x + u * by, y + v * by];
const between = (a: Spot, b: Spot, t: number): Spot => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
/** A spot of a limb and how thick that is there. The third number goes towards us. */
type Joint = readonly [x: number, y: number, z: number, half: number];
/** The body as `flesh.ts` draws it, in map units from the spot between the soles. */
export type Body = Readonly<{
  /** Middle, half width and half height of both eggs, how they lean, and where the face has its middle. */
  belly: readonly number[]; head: readonly number[]; lean: number; face: Spot; stalk: readonly Joint[];
  legs: readonly (readonly Joint[])[]; arms: readonly (readonly Joint[])[]; hairs: readonly (readonly Joint[])[];
  /** The berry in its hands, the pot and the paper. What is not there has no size, or a 0 at the end. */
  fruit: Joint; pot: Joint; paper: Joint;
}>;

/** How many joints a leg, an arm and a rootlet have, and how many rootlets there are at the hands and the feet. */
export const [LEG, ARM, HAIR, HAIRS] = [3, 7, 3, 2 * (4 + 1)] as const;

/** How large the berry is, and how thick an arm that bends at its elbow, from the shoulder to where the rootlets begin. */
const [BERRY, THICK] = [.32, [.2, .195, .18, .165, .15, .13, .115]] as const;
/** How long such an arm is from the shoulder to its elbow, and from there to the wrist. */
const [UPPER, FORE] = [.46, .56] as const;
/** Folded arms, by how far each joint lies to the right of the middle between the shoulders, above that, and off the skin. The left one lies over the right one, whose hand is under it. */
const FOLDED = [
  [[-.84, -.04, -.1], [-1.02, -.26, .05], [-1.06, -.54, .06], [-.6, -.6, .12], [-.05, -.42, .2], [.42, -.2, .26], [.62, -.11, .25]],
  [[.84, -.04, -.1], [1.02, -.26, 0], [1.06, -.55, 0], [.6, -.64, 0], [.05, -.48, .02], [-.42, -.2, .1], [-.8, -.02, -.2]],
] as const;
/** How the rootlets of a hand lie round the berry: how high above its middle each crosses it, and how far round it reaches from the side, in radians. The berry shows above them and between both hands. */
const ROUND = [[.2, .5], [.07, .86], [-.08, 1.04], [-.21, 1.2]] as const;

/** Half the width and the height of the pot over the middle of its mouth, and half those of the mouth. */
export const POT = [1.42, 1.45, 1.5, .72] as const;
/** Half the width of the paper, how far it goes on above the spot by which it is held, and how far below that. */
export const PAPER = [.33, .07, 1.5] as const;

export function bodyOf(pose: Pose, later?: Arms): Body & Holds {
  const { crown, hip, belly: swing, turn, nod } = pose;
  const long = Math.hypot(crown[0] - hip[0], crown[1] - hip[1]);
  // It keeps its volume: squashed it gets broad, and slim when it is pulled.
  const [tall, fat] = [long / TALL, Math.sqrt(TALL / long) ** .85];
  const control: Spot = [(crown[0] + hip[0]) / 2 + swing * 2, (crown[1] + hip[1]) / 2];
  const spine = (t: number): Spot => between(between(hip, control, t), between(control, crown, t), t);
  const lean = Math.atan2(crown[0] - hip[0], crown[1] - hip[1]);
  const up: Spot = [Math.sin(lean), Math.cos(lean)];
  const right: Spot = [up[1], -up[0]];
  const egg = ({ at, wide, high }: typeof BELLY | typeof HEAD) => [...spine(at), wide * fat, high * tall] as const;
  const [low, top] = [egg(BELLY), egg(HEAD)];
  /** How broad the trunk is at the height of a spot, and how far that is from its middle. */
  const girth = (spot: Spot) => {
    let half = 0;
    let off = 0;
    for (const [x, y, wide, high] of [low, top]) {
      const [u, v] = [spot[0] - x, spot[1] - y];
      const own = wide * Math.sqrt(Math.max(0, 1 - ((u * up[0] + v * up[1]) / high) ** 2));
      if (own > half) [half, off] = [own, u * right[0] + v * right[1]];
    }
    return { half, off };
  };

  const yaw = turn * Math.PI / 2;
  const aside = Math.sin(yaw);
  const legs = [pose.left, pose.right].map((foot, i): Joint[] => {
    const from = add(spine(.12), right, (i ? .5 : -.5) * fat);
    return [[...from, 0, .43 * fat], [...add(between(from, foot, .5), right, i ? .03 : -.03), .06, .31], [foot[0], foot[1] + .19, .12, .2]];
  });
  /** How far out something so thick lies on the trunk. */
  const outOf = (spot: Spot, half: number) => { const trunk = girth(spot); return Math.sqrt(Math.max(0, (trunk.half + .7 * half) ** 2 - trunk.off ** 2)) * DEEP; };
  const ends = [pose.leftHand, pose.rightHand].map((reach, i) => add(add(spine(.53), right, (i ? 1 : -1) * fat * mix(.74, .5, Math.abs(aside))), reach));
  const berry = later && 'berry' in later ? add(between(ends[0], ends[1], .5), later.berry) : undefined;
  const fruit: Joint = berry ? [...berry, outOf(berry, 0) + .9 * BERRY, BERRY] : [0, 0, -9, 0];
  const things = later && 'hands' in later ? later : undefined;
  const [pot, paper]: [Joint, Joint] = [things?.pot ? [...things.pot, 1] : [0, 0, 0, 0], things?.paper ? [...things.paper, 1] : [0, 0, 0, 0]];
  /** How far out the skin, the pot or the paper lies at a spot, whichever is before the others there. */
  const front = (spot: Spot) => {
    const own = ([x, y, lean]: Joint): Spot => { const [u, v] = [spot[0] - x, spot[1] - y]; return [u * Math.cos(lean) + v * Math.sin(lean), v * Math.cos(lean) - u * Math.sin(lean)]; };
    const [[u, v], [a, b]] = [own(pot), own(paper)];
    const k = Math.hypot(...(v > 0 ? [u / POT[0], v / POT[1]] : [u / POT[2], v / POT[3]]));
    return Math.max(outOf(spot, 0), pot[3] ? k < 1 ? 1.3 + .45 * Math.sqrt(1 - k * k) : 1.2 : 0, paper[3] && Math.abs(a) < PAPER[0] && b < PAPER[1] ? things?.pinches ? 2.05 : 1.82 : 0);
  };
  /** An arm that bends at its elbow on the way to a hand. That stands out to the side as far as the way leaves it to, and `near` tells how far out the hand is. */
  function bent(i: number, wrist: Spot, end: Spot, near: number, over?: Spot): Joint[] {
    const sign = i ? 1 : -1;
    // It comes from the side of the trunk.
    const joint = add(add(spine(.53), right, sign * fat * (mix(.74, .5, Math.abs(aside)) + .1)), up, -.12);
    const [dx, dy] = [wrist[0] - joint[0], wrist[1] - joint[1]];
    const far = Math.hypot(dx, dy);
    const long = Math.max(1, far / (.98 * (UPPER + FORE)));
    const along = ((UPPER * long) ** 2 - (FORE * long) ** 2 + far ** 2) / (2 * far);
    // Always away from the trunk, whether the hand is above the shoulder or below.
    const out = Math.sqrt(Math.max(0, (UPPER * long) ** 2 - along ** 2)) * (dy < 0 ? sign : -sign);
    const elbow: Spot = over ?? [joint[0] + dx / far * along - dy / far * out, joint[1] + dy / far * along + dx / far * out];
    const spots = [joint, between(joint, elbow, .55), elbow, between(elbow, wrist, .36), between(elbow, wrist, .7), wrist, end];
    return spots.map((spot, k): Joint => [...spot, over && k ? front(spot) + .8 * THICK[k] : mix(outOf(spot, THICK[k]) - (k ? 0 : .12), near, smooth((k - 2) / 3)), THICK[k]]);
  }
  const arms = [pose.leftHand, pose.rightHand].map((reach, i) => {
    const sign = i ? 1 : -1;
    const shoulder = add(spine(.53), right, sign * fat * mix(.74, .5, Math.abs(aside)));
    const end = ends[i];
    if (later && 'folded' in later) {
      const joints = FOLDED[i].map(([u, v, lift], k): Joint => {
        const spot = add(add(spine(.53), right, u * fat), up, v * tall);
        return [...spot, outOf(spot, THICK[k]) + lift, THICK[k]];
      });
      return { joints, end: [joints[ARM - 1][0], joints[ARM - 1][1]] as Spot };
    }
    // The hands lie at both sides of the berry and a little under it.
    if (berry) return { joints: bent(i, add(berry, [sign * (BERRY + .2), -.17]), add(berry, [sign * (BERRY + .04), -.12]), fruit[2]), end: berry };
    if (things) {
      const [x, y, way, ...elbow] = things.hands[i];
      const to: Spot = [Math.cos(way * Math.PI / 180), Math.sin(way * Math.PI / 180)];
      const near = i && things.pinches ? 2.05 : front(add([x, y], to, .1)) - .02;
      return { joints: bent(i, [x, y], add([x, y], to, .1), near, elbow.length ? [elbow[0], elbow[1]] : undefined), end: i && things.paper ? add([x, y], to, .22) : [x, y] as Spot };
    }
    const [dx, dy] = reach;
    const far = Math.hypot(dx, dy) || 1;
    const knee: Spot = [(shoulder[0] + end[0]) / 2 + sign * dy / far * pose.elbows[i], (shoulder[1] + end[1]) / 2 - sign * dx / far * pose.elbows[i]];
    // In a turn the arm on the far side is hidden by the body.
    const before = pose.before[i] > .5 && (i ? -aside : aside) > -.55 && Math.cos(yaw) > -.3 ? 1 : -1;
    const joints = Array.from({ length: ARM }, (_, k): Joint => {
      const t = k / (ARM - 1);
      const [x, y] = between(between(shoulder, knee, t), between(knee, end, t), t);
      const half = mix(.27, .105, t ** .75);
      // It lies on the trunk and not in it, but it grows out of its side.
      return [x, y, before * outOf([x, y], half) * smooth(t * 2.2), half];
    });
    return { joints, end };
  });
  /** A rootlet that sets out one way and goes on in another, as thin as a hair at its end. */
  const hair = ([x, y, z]: readonly [number, number, number], first: number, then: number, far: number, thick: number): Joint[] => {
    const middle: Spot = [x + Math.cos(first) * far * .5, y + Math.sin(first) * far * .5];
    return [[x, y, z, thick * 1.5], [...middle, z + .02, thick], [middle[0] + Math.cos(then) * far * .5, middle[1] + Math.sin(then) * far * .5, z, .009]];
  };
  /** Like thin crooked fingers they go on where an arm ends, and hang a little. */
  const fingers = arms.flatMap(({ joints }, i) => {
    const [[a, b], [x, y, z]] = [joints.at(-2)!, joints.at(-1)!];
    const way = Math.atan2(y - b, x - a);
    if (berry) {
      // Round the side of the berry and over its face.
      const sign = i ? 1 : -1;
      return ROUND.map(([high, round]): Joint[] => {
        const spot = (angle: number, off: number, thick: number): Joint => {
          const ring = Math.sqrt((BERRY + off) ** 2 - high ** 2);
          return [berry[0] + sign * ring * Math.cos(angle), berry[1] + high, fruit[2] + ring * Math.sin(angle), thick];
        };
        return [[x + sign * .02, y + .45 * (high + .06), z + .04, .072], spot(.42 * round, .05, .058), spot(round, .035, .03)];
      });
    }
    if (things) {
      // Side by side over the edge of what it takes hold of. Of those that pinch the paper the last one is behind it.
      const [, , degrees] = things.hands[i];
      const [turn_, aside_] = [degrees * Math.PI / 180, (degrees + 90) * Math.PI / 180];
      return Array.from({ length: 4 }, (_, k): Joint[] => {
        const off = k - 1.5;
        const spot = (far: number, thick: number): Joint => {
          // They spread a little and draw together again at their tips.
          const angle = turn_ + off * (.2 - .16 * far / .45);
          const at: Spot = [x + .1 * off * Math.cos(aside_) + far * Math.cos(angle), y + .1 * off * Math.sin(aside_) + far * Math.sin(angle)];
          return [...at, i && things.pinches ? k === 3 ? 1.94 : 2.13 : front(at) + .06, thick];
        };
        const long = .38 + .07 * Math.sin(k * 1.05);
        return [spot(.04, .06), spot(.52 * long, .052), spot(long, .026)];
      });
    }
    // The one that rests on the other arm lies there with its rootlets side by side, and nothing is seen of those of the other.
    if (later && 'folded' in later) return Array.from({ length: 4 }, (_, k) => i ? hair([0, y, 0], 0, 0, .1, .01) : hair([x, y, z], way + (k / 3 - .5) * 1.1, way + (k / 3 - .5) * .7 - .75, .4 - .05 * Math.abs(k - 1.5), .042));
    return Array.from({ length: 4 }, (_, k) => {
      const first = way + (k / 3 - .5) * 1.75;
      return hair([x, y, z], first, way + (first - way) * .45 - .62 * Math.sign(Math.cos(way) || 1) * (.6 + .4 * Math.sin(k * 2.4 + i)), .47 * (.76 + .36 * ((k * 5 + i * 3) % 4) / 3), .036);
    });
  });
  /** A thin tail trails off each foot over the ground. */
  const tails = legs.map((leg, i) => {
    const [x, y, z] = leg[LEG - 1];
    const sign = i ? 1 : -1;
    const turned = (angle: number) => i ? angle : Math.PI - angle;
    return hair([x + sign * .13, y - .1, z], turned(-.28), turned(.34), i ? .5 : .42, .026);
  });
  const tip = add(crown, up, .17);
  return {
    belly: low, head: top, lean, face: add(spine(.735 + .055 * nod), up, 0),
    stalk: [[...add(crown, up, -.08), 0, .17], [...add(add(crown, up, .06), right, .03), .02, .115], [...tip, .02, .085]],
    legs, arms: arms.map(({ joints }) => joints),
    hairs: [...fingers, ...tails], fruit, pot, paper,
    crown: tip, palm: between(arms[0].end, arms[1].end, .5), hand: arms[1].end,
  };
}

/** The pose that lies such a share of the way from one to another. */
export function inBetween(from: Pose, to: Pose, t: number): Pose {
  const part = (a: unknown, b: unknown): unknown => typeof a === 'number' ? mix(a, b as number, t) : (a as readonly number[]).map((value, i) => mix(value, (b as readonly number[])[i], t));
  return Object.fromEntries(Object.entries(from).map(([name, value]) => [name, part(value, to[name as keyof Pose])])) as Pose;
}
