/**
 * The round beast as a layout: flat shapes that say where everything of it is in a drawing and how large. The painter is shown these,
 * so that it stays one ball of one size from the first drawing to the last. Lengths are hundredths of a map unit, from the spot on
 * which it stands, to the right and up.
 */
import { mix } from '@daoyuan/world-map/ui/tooling';

type Pair = readonly [x: number, y: number];
type Eyes = 'open' | 'wide' | 'shock' | 'shut' | 'glad' | 'sly' | 'dizzy' | 'squint';
type Mouth = 'small' | 'smile' | 'o' | 'open' | 'wail' | 'tight' | 'wave';
export type Pose = Readonly<{
  /** The middle of the ball, its half axes, and how far it leans over to the right, in degrees. */
  at: Pair; size: Pair; lean: number;
  /** Where its face looks, from -1 to 1 to the right and up, and where its eyes do within that. */
  face: Pair; look: Pair;
  /** Each ear, the left one on the picture first: how far it is raised over level, in degrees, how far its tip hangs, and how long it is. */
  ears: readonly [Pair, Pair]; long: number;
  /** Both forepaws and both feet, the left ones first. A forepaw in front of the body is drawn over it. */
  paws: readonly [Pair, Pair]; feet: readonly [Pair, Pair];
  /** The middle of the brush of its tail. */
  tail: Pair;
  brows: Pair;
  eyes: Eyes; mouth: Mouth;
  /** Everything turned about the middle of the ball, in degrees. For somersaults only. */
  turn: number;
  /** Whether both forepaws are behind its back, or only the right one, which reaches up behind its head. */
  behind: 'none' | 'right' | 'both';
}>;

const SITS: Pose = {
  at: [0, 92], size: [95, 92], lean: 0, face: [.42, -.02], look: [.3, 0], ears: [[8, 14], [10, 14]], long: 88,
  paws: [[-20, 17], [36, 15]], feet: [[-50, 9], [54, 8]], tail: [-104, 44], brows: [0, 0], eyes: 'open', mouth: 'small', turn: 0, behind: 'none',
};
export const posed = (changes: Partial<Pose>, from: Pose = SITS): Pose => ({ ...from, ...changes });

/** What lies a share of the way between two poses. What cannot be halved changes in the middle. */
export function between(one: Pose, other: Pose, share: number): Pose {
  const pair = (a: Pair, b: Pair): Pair => [mix(a[0], b[0], share), mix(a[1], b[1], share)];
  const near = share < .5 ? one : other;
  return {
    at: pair(one.at, other.at), size: pair(one.size, other.size), lean: mix(one.lean, other.lean, share), face: pair(one.face, other.face), look: pair(one.look, other.look),
    ears: [pair(one.ears[0], other.ears[0]), pair(one.ears[1], other.ears[1])], long: mix(one.long, other.long, share),
    paws: [pair(one.paws[0], other.paws[0]), pair(one.paws[1], other.paws[1])], feet: [pair(one.feet[0], other.feet[0]), pair(one.feet[1], other.feet[1])],
    tail: pair(one.tail, other.tail), brows: pair(one.brows, other.brows), eyes: near.eyes, mouth: near.mouth, turn: mix(one.turn, other.turn, share), behind: near.behind,
  };
}

/** As flat shapes, to film the scene before anything is painted, and as the blue construction lines of an animator, for the painter to clean up. */
const LOOKS = {
  flat: { fur: '#786c85', shade: '#574d66', mane: '#e9e3e6', face: '#fcf7ee', limb: '#2f2736', mark: '#2f2736', iris: '#d3a05c', line: '#2a222e', rose: '#c98e8c', wide: 2.6 },
  rough: { fur: '#fff', shade: 'none', mane: '#fff', face: '#fff', limb: '#fff', mark: '#1b3bff', iris: '#ffd48a', line: '#1b3bff', rose: '#ffc4c4', wide: 1.9 },
} as const;
export type Look = keyof typeof LOOKS;
type Paint = typeof LOOKS[Look];
const to = (value: number) => value.toFixed(1);
const RAD = Math.PI / 180;

/** Fur around an oval, lock after lock. Each is given by the angle at which it begins, how far its tip lies along and how far out, in shares of the oval. */
function furred([x, y]: Pair, [wide, tall]: Pair, locks: readonly (readonly [at: number, tip: number, out: number])[]) {
  const spot = (a: number, r: number) => `${to(x + Math.cos(a) * wide * r)} ${to(-(y + Math.sin(a) * tall * r))}`;
  return `${locks.reduce((path, [at, tip, out], i) => {
    const next = i + 1 < locks.length ? locks[i + 1][0] : locks[0][0] + 2 * Math.PI;
    // A lock is full on the side to which it does not point, and hollow on the other.
    const [near, far] = tip > (at + next) / 2 ? [at, next] : [next, at];
    const [full, hollow] = [`${spot(mix(near, tip, .45), 1 + out * .85)}`, `${spot(mix(far, tip, .35), 1 + out * .25)}`];
    return `${path}Q${near === at ? full : hollow} ${spot(tip, 1 + out)}Q${near === at ? hollow : full} ${spot(next, 1)}`;
  }, `M${spot(locks[0][0], 1)}`)}Z`;
}
/** Its mane, parted over the forehead: short there, long at the cheeks and with a beard, and no lock like the next. */
const MANE = [
  [-75, -66, .23], [-55, -50, .39], [-32, -28, .46], [-8, -6, .43], [15, 16, .35], [37, 38, .29], [56, 58, .20], [73, 80, .11], [90, 99, .14],
  [107, 122, .21], [124, 142, .28], [143, 164, .37], [165, 186, .45], [188, 208, .46], [212, 230, .37], [235, 246, .26], [255, 272, .33],
].map(([at, tip, out]) => [at * RAD, tip * RAD, out] as const);
/** Its tail, a brush whose locks all point up and away. */
const BRUSH = [[-150, -168, .22], [-120, -140, .30], [165, 148, .42], [130, 112, .46], [92, 74, .38], [52, 38, .30], [10, -6, .18], [-60, -80, .16]].map(([at, tip, out]) => [at * RAD, tip * RAD, out] as const).sort((one, other) => one[0] - other[0]);
/** The edge of its coat: smooth on the back, where the light lies, and shaggy below. */
const COAT = Array.from({ length: 23 }, (_, i) => {
  const uneven = (salt: number) => ((i * 7 + salt * 5) % 11) / 11;
  const at = (i + .55 * uneven(1)) / 23 * 2 * Math.PI;
  const below = .5 - .5 * Math.sin(at);
  // It hangs down on both sides.
  const down = Math.cos(at) > 0 ? -1 : 1;
  return [at, at + (down > 0 ? .24 : .03), (.012 + .05 * below) * (.5 + .9 * uneven(2))] as const;
});

function ear([x, y]: Pair, side: number, [raised, hangs]: Pair, long: number, wide: number, paint: Paint) {
  // The spine of the ear leaves the head at one angle and arrives at the tip at another.
  const [first, last] = [raised * RAD, (raised - 2 * hangs) * RAD];
  const [half, tip] = [[.5, first], [1, (first + last) / 2]].map(([share, a]): Pair => [x + side * Math.cos(a) * long * share, y + Math.sin(a) * long * share]);
  const off = (from: Pair, a: number, by: number): Pair => [from[0] - side * Math.sin(a) * by, from[1] + Math.cos(a) * by];
  const p = ([u, v]: Pair) => `${to(u)} ${to(-v)}`;
  const outer = `M${p(off([x, y], first, wide * .32))}Q${p(off(half, first, wide * 1.05))} ${p(tip)}Q${p(off(half, first, -wide * .85))} ${p(off([x, y], first, -wide * .42))}Z`;
  const inner = `M${p(off([x + side * 10, y], first, wide * .06))}Q${p(off(half, first, wide * .5))} ${p([mix(half[0], tip[0], .72), mix(half[1], tip[1], .72)])}Q${p(off(half, first, -wide * .5))} ${p(off([x + side * 10, y], first, -wide * .2))}Z`;
  return `<path d="${outer}" fill="${paint.limb}" stroke="${paint.line}" stroke-width="${paint.wide}"/><path d="${inner}" fill="${paint.rose}"/>`;
}

function eye([x, y]: Pair, kind: Eyes, side: number, [lx, ly]: Pair, narrow: number, lean: number, { mark: INK, iris, face: FACE }: Paint) {
  const w = 9.5 * narrow;
  const line = (d: string, weight = 4.6) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${to(weight)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  // A closed lid is one stroke, full in the middle and thin where it ends, over a cheek that is pushed up.
  const lid = (from: Pair, over: Pair, till: Pair, full: number) => `<path d="M${to(from[0])} ${to(-from[1])}Q${to(over[0])} ${to(-over[1])} ${to(till[0])} ${to(-till[1])}Q${to(over[0])} ${to(-over[1] + full)} ${to(from[0])} ${to(-from[1])}Z" fill="${INK}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>`;
  const cheek = (down: number) => `<path d="M${to(x - w * 1.1)} ${to(-y + down - 1)}Q${to(x)} ${to(-y + down - 7)} ${to(x + w * 1.1)} ${to(-y + down - 1)}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>`;
  if (kind === 'shut') return lid([x - w * 1.1, y + 1], [x, y - 11], [x + w * 1.1, y + 1], -7);
  if (kind === 'glad') return lid([x - w * 1.25, y - 5], [x, y + 17], [x + w * 1.25, y - 5], 8) + cheek(14);
  // Squeezed shut: the lids meet in a fold that points at the nose, with creases behind.
  if (kind === 'squint') return `${lid([x - w * side * 1.1, y + 9], [x + w * side * .5, y + 5], [x + w * side, y - 1], 6)}${lid([x - w * side, y - 7], [x + w * side * .2, y - 5], [x + w * side, y - 1], -4)}`;
  const tall = kind === 'wide' ? 17 : kind === 'shock' ? 17 : 14;
  const wide = kind === 'wide' ? w * 1.3 : kind === 'shock' ? w * 1.5 : w * 1.12;
  // The iris is warm and shows where the pupil turns away from it. One that is dizzy looks two ways at once, one that is frightened has pupils like pinheads.
  const loose = kind === 'dizzy' ? (side > 0 ? 2.3 : -.8) + lean * .12 : 0;
  const [px, py] = kind === 'dizzy' ? [Math.cos(loose) * wide * .42, Math.sin(loose) * 5.5] : [lx * wide * .34, ly * 4];
  const pupil = kind === 'dizzy' ? .48 : kind === 'shock' ? .22 : .80;
  const ball = `<ellipse cx="${to(x)}" cy="${to(-y)}" rx="${to(wide)}" ry="${tall}" fill="${kind === 'shock' ? '#fff' : iris}" stroke="${INK}" stroke-width="${kind === 'shock' ? 1 : 2.6}"/>${kind === 'shock' ? `<ellipse cx="${to(x + px)}" cy="${to(-y - py)}" rx="${to(wide * .52)}" ry="${to(tall * .5)}" fill="${iris}"/>${line(`M${to(x - wide)} ${to(-y - tall * .3)}Q${to(x - wide * .8)} ${to(-y - tall)} ${to(x)} ${to(-y - tall)}T${to(x + wide)} ${to(-y - tall * .3)}`, 3)}` : ''}
    <ellipse cx="${to(x + px)}" cy="${to(-y - py)}" rx="${to(wide * pupil)}" ry="${to(tall * pupil)}" fill="${INK}"/>${kind === 'shock' ? '' : `<circle cx="${to(x + px - wide * .22)}" cy="${to(-y - py - tall * .36)}" r="${to(wide * .26)}" fill="#fff"/>`}`;
  // A lowered lid cuts off the upper half.
  const lowered = kind === 'sly' ? .5 : kind === 'dizzy' ? 1.15 : 0;
  return lowered ? `${ball}<path d="M${to(x - wide - 4)} ${to(-y - tall - 4)}h${to(2 * wide + 8)}v${to(tall * lowered + (kind === 'sly' ? 9 : -8))}q${to(-wide - 4)} -5 ${to(-2 * wide - 8)} 0z" fill="${FACE}"/>${line(`M${to(x - wide - 2)} ${to(-y - tall + (kind === 'sly' ? 15 : 5))}q${to(wide + 2)} -6 ${to(2 * wide + 4)} 0`, 4)}` : ball;
}

/** The beast in one drawing, as an SVG group around the spot on which it stands. */
export function drawn(pose: Pose, look: Look = 'flat'): string {
  const { at: [x, y], size: [wide, tall], lean, face: [fx, fy], look: gaze, ears, long, paws, feet, tail, brows, eyes, mouth, turn, behind } = pose;
  const paint: Paint = LOOKS[look];
  const { line, mark } = paint;
  /** A leg or an arm from where it leaves the body to its paw. It narrows towards that. Its upper end has no line, so that it grows out of the coat and is not laid onto it. A foot is drawn by itself. */
  const limb = ([u, v]: Pair, [s, t]: Pair, weight: number, shod = false) => {
    const bend: Pair = [(s + u) / 2 + (u - s) * .1, (t + v) / 2 + 4];
    const spot = (share: number): Pair => [0, 1].map((axis) => (1 - share) ** 2 * [s, t][axis] + 2 * (1 - share) * share * bend[axis] + share ** 2 * [u, v][axis]) as unknown as Pair;
    const steps = Array.from({ length: 9 }, (_, i) => i / 8);
    const sides = [1, -1].map((side) => steps.map((share): Pair => {
      const [from, till] = [spot(Math.max(0, share - .06)), spot(Math.min(1, share + .06))];
      const long = Math.hypot(till[0] - from[0], till[1] - from[1]) || 1;
      const half = weight * (.66 - .18 * share);
      const [x_, y_] = spot(share);
      return [x_ - (till[1] - from[1]) / long * half * side, y_ + (till[0] - from[0]) / long * half * side];
    }));
    const p = ([x_, y_]: Pair) => `${to(x_)} ${to(-y_)}`;
    const line_ = (points: readonly Pair[]) => `M${points.map(p).join('L')}`;
    const angle = Math.atan2(-(v - bend[1]), u - bend[0]) / RAD;
    const paw = `<ellipse cx="${to(u)}" cy="${to(-v)}" rx="16" ry="13.5" transform="rotate(${to(angle)} ${to(u)} ${to(-v)})" fill="${paint.limb}"`;
    return `${shod ? '' : `${paw} stroke="${line}" stroke-width="${2 * paint.wide}"/>`}<path d="${line_([...sides[0], ...[...sides[1]].reverse()])}Z" fill="${paint.limb}"/>
      <path d="${line_(sides[0].slice(3))}${line_(sides[1].slice(3))}" fill="none" stroke="${line}" stroke-width="${paint.wide}" stroke-linecap="round"/>${shod ? '' : `${paw}/>`}`;
  };
  /** A spot on the ball, by shares of its half axes. */
  const on = (u: number, v: number): Pair => {
    const [c, s] = [Math.cos(lean * RAD), Math.sin(lean * RAD)];
    return [x + u * wide * c + v * tall * s, y + v * tall * c - u * wide * s];
  };
  const middle = on(fx * .44, .08 + fy * .34);
  const narrow = 1 - .34 * Math.abs(fx);
  // Pressed flat or drawn out long, the face goes along with the ball.
  const disc: Pair = [(62 * narrow + 4) * (wide / 95) ** .8, 58 * (tall / 92) ** .55];
  const inFace = (u: number, v: number): Pair => {
    const [c, s] = [Math.cos(lean * RAD * .8), Math.sin(lean * RAD * .8)];
    const [a, b] = [u * narrow + fx * 9, v];
    return [middle[0] + a * c + b * s, middle[1] + b * c - a * s];
  };
  // One that is blown over to the other side stands higher on the head.
  const [blown, held] = ears.map(([raised]) => Math.max(0, Math.min(1, (raised - 84) / 40)));
  const roots = [on(-.74 + fx * .34 + .42 * blown, .56 + .3 * blown), on(.74 + fx * .2 - .42 * held, .56 + .3 * held)];
  // The one that turns away from us is shorter and lies behind the ball.
  const away = fx > .18 ? 1 : fx < -.18 ? 0 : -1;
  const both = ears.map((own, i) => ear(roots[i], i ? 1 : -1, own, long * (i === away ? .8 : 1), 34, paint));
  const [nose, lips] = [inFace(0, -7), inFace(0, -18)];
  const mouths: Readonly<Record<Mouth, string>> = {
    small: `<path d="M${to(nose[0])} ${to(-nose[1] + 3)}V${to(-nose[1] + 9)}M${to(nose[0] - 9)} ${to(-nose[1] + 8)}q3 6 9 1.5q6 4.5 9 -1.5" fill="none" stroke="${mark}" stroke-width="2.4" stroke-linecap="round"/>`,
    smile: `<path d="M${to(lips[0] - 17)} ${to(-lips[1] - 4)}q17 17 34 0" fill="none" stroke="${mark}" stroke-width="3.6" stroke-linecap="round"/>`,
    tight: `<path d="M${to(nose[0])} ${to(-nose[1] + 3)}V${to(-nose[1] + 9)}M${to(nose[0] - 8)} ${to(-nose[1] + 11)}q8 -3.5 16 0" fill="none" stroke="${mark}" stroke-width="2.6" stroke-linecap="round"/>`,
    wave: `<path d="M${to(lips[0] - 13)} ${to(-lips[1] + 2)}q4 -7 8.6 0t8.6 0t8.6 0" fill="none" stroke="${mark}" stroke-width="3.2" stroke-linecap="round"/>`,
    o: `<ellipse cx="${to(lips[0])}" cy="${to(-lips[1] + 4)}" rx="6" ry="8" fill="${look === 'flat' ? '#5a2a2c' : mark}"/>`,
    wail: `<path d="M${to(lips[0] - 13)} ${to(-lips[1] + 11)}Q${to(lips[0] - 12)} ${to(-lips[1] - 8)} ${to(lips[0])} ${to(-lips[1] - 8)}T${to(lips[0] + 13)} ${to(-lips[1] + 11)}Q${to(lips[0])} ${to(-lips[1] + 3)} ${to(lips[0] - 13)} ${to(-lips[1] + 11)}z" fill="${look === 'flat' ? '#7c3436' : 'none'}" stroke="${mark}" stroke-width="3" stroke-linejoin="round"/>`,
    open: `<path d="M${to(lips[0] - 17)} ${to(-lips[1] - 2)}h34q-2 27 -17 27t-17 -27z" fill="${look === 'flat' ? '#7c3436' : 'none'}" stroke="${mark}" stroke-width="3"/>`,
  };
  const seen = [inFace(-25, 9), inFace(25, 9)];
  const dots = [inFace(-22, 33 + brows[0]), inFace(22, 33 + brows[1])];
  // An arm that is raised comes from farther out, so that it does not cross the face.
  const shoulders = paws.map(([u, v], i) => {
    const up = Math.max(0, Math.min(1, (v - 60) / 60));
    // One that reaches over to the other side passes under the chin.
    const over = i ? 0 : Math.max(0, Math.min(1, u / 40)) * up;
    // On all fours a leg drops from above its paw.
    if (!up || (u > 60 && v < 90 && behind === 'none')) return on(Math.max(i ? .28 : -.46, Math.min(i ? .7 : .4, .72 * (u - x) / wide)), -.56);
    if (i && behind === 'right') return on(.56, -.12);
    return on((i ? .5 + fx * .06 : -.44 + fx * .1) + (i ? .3 : -.34) * (up - over) + .62 * over, -.6 + .5 * (up - over) + .12 * over);
  });
  const arms = paws.map((paw, i) => limb(paw, shoulders[i], 24));
  const [back, front] = behind === 'both' ? [arms, []] : behind === 'right' ? [[arms[1]], [arms[0]]] : [[], arms];
  // A foot that is set far out shows its leg.
  const legs = feet.map((foot) => {
    const hip = on(Math.max(-.62, Math.min(.5, .74 * (foot[0] - x) / wide)), -.5);
    return Math.hypot(foot[0] - hip[0], foot[1] - hip[1]) > 44 ? limb(foot, hip, 27, true) : '';
  });
  // Seen from the side it has a haunch over its hind foot.
  const [hx, hy] = feet[0];
  const haunch = fx > .12 && hy < 24 && Math.abs(turn) < 1 ? `<path d="M${to(hx - 15)} ${to(-hy - 16)}Q${to(hx - 4)} ${to(-hy - 50)} ${to(hx + 22)} ${to(-hy - 42)}Q${to(hx + 40)} ${to(-hy - 34)} ${to(hx + 33)} ${to(-hy - 6)}" fill="none" stroke="${line}" stroke-width="${to(paint.wide * .8)}" stroke-linecap="round" opacity=".75"/>` : '';
  const turned = turn ? ` transform="rotate(${to(turn)} ${to(x)} ${to(-y)})"` : '';
  // Face and mane are one fur. Only the muzzle and the cheeks stand out of it a little.
  const [snout, chin, cheek] = [inFace(-17, -9), inFace(0, -36), inFace(17, -9)];
  const muzzle = `<path d="M${to(snout[0])} ${to(-snout[1])}Q${to(snout[0])} ${to(-chin[1])} ${to(chin[0])} ${to(-chin[1])}T${to(cheek[0])} ${to(-cheek[1])}" fill="none" stroke="${line}" stroke-width="1.1" stroke-linecap="round" opacity=".55"/>`;
  const root: Pair = [mix(tail[0], on(-.8, -.5)[0], .55), mix(tail[1], on(-.8, -.5)[1], .55)];
  return `<g${turned}>
    <ellipse cx="${to(root[0])}" cy="${to(-root[1])}" rx="30" ry="26" fill="${paint.face}" stroke="${line}" stroke-width="${paint.wide}"/><path d="${furred(tail, [38, 35], BRUSH)}" fill="${paint.face}" stroke="${line}" stroke-width="${paint.wide}"/>
    ${both.filter((_, i) => i === away).join('')}${back.join('')}
    <path d="${furred([x, y], [wide * .985, tall * .985], COAT)}" fill="${paint.fur}" stroke="${line}" stroke-width="${paint.wide}" stroke-linejoin="round" transform="rotate(${to(lean)} ${to(x)} ${to(-y)})"/>
    <ellipse cx="${to(x + 8)}" cy="${to(-y + tall * .52)}" rx="${to(wide * .7)}" ry="${to(tall * .36)}" fill="${paint.shade}" opacity=".7"/>${haunch}
    ${legs.join('')}${feet.map(([u, v]) => `<ellipse cx="${to(u)}" cy="${to(-v)}" rx="22" ry="12" fill="${paint.limb}" stroke="${line}" stroke-width="${paint.wide}"/>`).join('')}
    <path d="${furred(middle, [disc[0] + 7, disc[1] + 7], MANE)}" fill="${paint.mane}" stroke="${line}" stroke-width="${paint.wide}" stroke-linejoin="round" transform="rotate(${to(lean * .8)} ${to(middle[0])} ${to(-middle[1])})"/>${muzzle}
    ${seen.map((spot, i) => eye(spot, eyes, i ? -1 : 1, gaze, narrow, lean, paint)).join('')}
    ${dots.map(([u, v]) => `<ellipse cx="${to(u)}" cy="${to(-v)}" rx="${to(6 * narrow)}" ry="5" fill="${mark}"/>`).join('')}
    <ellipse cx="${to(nose[0])}" cy="${to(-nose[1])}" rx="5.4" ry="4" fill="${mark}"/>${mouths[mouth]}
    ${both.filter((_, i) => i !== away).join('')}
    ${front.join('')}
  </g>`;
}

/** Where the crown of its head is in a drawing and how far it leans, and the ring round its mane on which a cord lies, for what it wears. */
export function worn({ at: [x, y], size: [wide, tall], lean, face: [fx, fy] }: Pose) {
  const [c, s] = [Math.cos(lean * RAD), Math.sin(lean * RAD)];
  const on = (u: number, v: number): Pair => [x + u * wide * c + v * tall * s, y + v * tall * c - u * wide * s];
  return { crown: on(fx * .2, .9), mane: on(fx * .44, .08 + fy * .34), lean };
}

/** All that one ever sees of the tamer: the wide sleeve of a robe, out of the reeds at the right. The hand stays inside. */
export type Sleeve = Readonly<{
  shoulder: Pair; wrist: Pair;
  /** Where the lower corner of its mouth hangs or flies, from the wrist. */
  corner: Pair;
  /** How far the lower seam sags, how it waves, and how wide the mouth gapes. */
  sags: number; waves: number; gapes: number;
}>;
const CLOTH = { cloth: '#fff', fold: '#1b3bff', band: '#fff', lining: '#ffc4c4', line: '#1b3bff', wide: 1.9 } as const;
export function sleeved({ shoulder: [sx, sy], wrist: [wx, wy], corner: [cx, cy], sags, waves, gapes }: Sleeve): string {
  const { cloth, fold, band, lining, line, wide } = CLOTH;
  const plus = (from: Pair, way: Pair, by: number): Pair => [from[0] + way[0] * by, from[1] + way[1] * by];
  const way = (from: Pair, till: Pair): Pair => { const long = Math.hypot(till[0] - from[0], till[1] - from[1]); return [(till[0] - from[0]) / long, (till[1] - from[1]) / long]; };
  const drawn_ = (points: readonly Pair[]) => points.map(([u, v]) => `${to(u)} ${to(-v)}`).join('L');
  const shares = Array.from({ length: 19 }, (_, i) => i / 18);
  // The upper edge lies on the arm. The mouth runs from the wrist down to its corner, and the seam from there back under the arm.
  const arm = way([wx, wy], [sx, sy]);
  const up: Pair = [-arm[1], arm[0]].map((share) => share * (arm[0] < 0 ? -1 : 1)) as unknown as Pair;
  const top = plus([wx, wy], up, 12);
  const low: Pair = [wx + cx, wy + cy];
  const edge = way(top, low);
  const into: Pair = edge[0] * arm[1] - edge[1] * arm[0] > 0 ? [-edge[1], edge[0]] : [edge[1], -edge[0]];
  const back: Pair = into[0] * arm[0] + into[1] * arm[1] > 0 ? into : [-into[0], -into[1]];
  // The mouth hangs in ripples, and its border and the lining behind it go along.
  const mouth = (t: number, by: number): Pair => plus([mix(top[0], low[0], t), mix(top[1], low[1], t)], back, by * Math.sin(Math.PI * Math.min(1, t * 1.15 + .02)) ** .5 + (7 + .3 * Math.abs(waves)) * Math.sin(t * 7.4 + waves * .11 + .4) * Math.sin(Math.PI * t));
  const crest = (t: number): Pair => plus([mix(top[0], sx + up[0] * 26, t), mix(top[1], sy + up[1] * 26, t)], up, 9 * Math.sin(t * 6.4 + waves * .05) * Math.sin(Math.PI * t) + (10 - waves * .15) * Math.sin(Math.PI * t));
  // The seam hangs in two swags, the longer one from the corner.
  const under = plus([sx, sy], up, -38);
  const seam = (t: number): Pair => plus([mix(low[0], under[0], t), mix(low[1], under[1], t)], up, -(sags * .8 + 5) * Math.sin(Math.PI * t) - (5 + sags * .25) * Math.sin(2 * Math.PI * t) + waves * .7 * Math.sin(3 * Math.PI * t) * (1 - t));
  // The folds run from the elbow to the mouth and to the corner, long and close together at the arm.
  const folds = ([[.92, .40, .05, .80], [.74, .66, .02, .62], [.58, .20, .12, .92], [.96, .90, .10, .95], [.40, .52, .30, 1.], [.66, .97, .25, .88]] as const).map(([from, till, first, last]) => {
    const [one, two] = [plus(crest(from), up, -7), mouth(till, 15)];
    const hangs = 9 + sags * .35 + 3 * Math.sin(waves + from * 9);
    return `M${drawn_(shares.map((share): Pair => { const t = mix(first, last, share); return plus([mix(one[0], two[0], t), mix(one[1], two[1], t)], up, -hangs * Math.sin(Math.PI * t) + 3 * Math.sin(t * 9 + from * 7)); }))}`;
  }).join('');
  return `<g stroke-linejoin="round" stroke-linecap="round">
    <path d="M${drawn_([...shares.map((t) => mouth(t, 4)), ...shares.map((t) => mouth(1 - t, -gapes))])}Z" fill="${lining}" stroke="${line}" stroke-width="${wide}"/>
    <path d="M${drawn_([...shares.map(crest), ...shares.map((t) => seam(1 - t)), ...shares.map((t) => mouth(1 - t, 4))])}Z" fill="${cloth}" stroke="${line}" stroke-width="${wide}"/>
    <path d="M${drawn_([...shares.map((t) => mouth(t, 4)), ...shares.map((t) => mouth(1 - t, 14))])}Z" fill="${band}" stroke="${line}" stroke-width="${wide * .8}"/>
    <path d="${folds}" fill="none" stroke="${fold}" stroke-width="1.4"/>
  </g>`;
}
