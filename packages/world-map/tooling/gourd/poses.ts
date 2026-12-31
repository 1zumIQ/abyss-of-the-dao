/** Every drawing of the beast as a pose of its layout, run by run. `life/gourd-beast.ts` says how long each is seen and where it stands by then. */
import { smooth } from '@daoyuan/world-map/ui/tooling';
import { between, posed, type Pose, type Sleeve } from './rig';

type Ease = (share: number) => number;
const quick: Ease = (t) => 1 - (1 - t) ** 2;
const late: Ease = (t) => t * t;
/** So many drawings on the way to a pose, with that as the last. */
const way = (from: Pose, to: Pose, count: number, ease: Ease = smooth) => Array.from({ length: count }, (_, i) => between(from, to, ease((i + 1) / count)));
/** The same through several poses. */
const ways = (from: Pose, ...legs: readonly (readonly [to: Pose, count: number, ease?: Ease])[]) => legs.flatMap(([to, count, ease], i) => way(i ? legs[i - 1][0] : from, to, count, ease));

const berry = posed({ face: [.5, -.24], look: [.4, -.8] });
const sniffs = posed({ at: [4, 80], size: [107, 74], lean: 15, face: [.7, -.3], look: [.5, -.9], ears: [[60, 4], [66, 2]], paws: [[34, 10], [88, 9]], feet: [[-76, 9], [-40, 8]], tail: [-98, 122] });
const wonders = posed({ lean: -6, face: [.36, .04], look: [.5, 0], ears: [[36, 2], [-14, 18]], brows: [5, -2] });
const idle = [
  berry, ...way(berry, sniffs, 3), posed({ ears: [[10, 2], [14, 0]], size: [96, 90], mouth: 'tight' }, sniffs),
  ...way(berry, wonders, 3), posed({ eyes: 'shut' }, wonders), posed({ eyes: 'shut' }, berry), posed({ tail: [-108, 58], ears: [[24, 4], [10, 14]] }, berry), posed({ tail: [-100, 34] }, berry),
];

const heeds = posed({ at: [0, 94], size: [92, 95], face: [.06, .05], look: [0, .1], ears: [[60, -6], [62, -6]], brows: [4, 4] });
const heed = [between(berry, heeds, .55), heeds, posed({ eyes: 'shut' }, heeds)];

const takes = posed({ at: [14, 76], size: [110, 71], lean: 15, face: [.76, -.42], look: [.4, -.9], mouth: 'open', ears: [[38, 6], [44, 4]], paws: [[40, 10], [112, 16]], feet: [[-72, 9], [-34, 8]], tail: [-94, 120] });
const reach = way(berry, takes, 6);

const starts = posed({ eyes: 'wide', mouth: 'o', ears: [[70, -10], [2, 8]], look: [.8, .2] }, takes);
const upright = posed({ at: [-4, 98], size: [89, 99], lean: -6, face: [.5, .1], look: [.8, 0], eyes: 'wide', mouth: 'o', ears: [[68, -10], [72, -10]], paws: [[-16, 24], [50, 40]], brows: [8, 8] });
const shies = posed({ at: [-14, 94], size: [92, 96], lean: -15, paws: [[-34, 16], [40, 48]] }, upright);
const freeze = [starts, posed({ ears: [[72, -10], [72, -10]] }, starts), ...ways(posed({ ears: [[72, -10], [72, -10]] }, starts), [upright, 2, quick], [shies, 2, quick])];

const asks = posed({ lean: -5, face: [.5, 0], look: [.8, -.3], ears: [[42, 0], [-16, 20]], brows: [6, 0], mouth: 'tight' });
const pries = posed({ at: [20, 78], size: [116, 73], lean: 3, face: [.78, -.14], look: [.9, 0], ears: [[40, 2], [46, 0]], paws: [[56, 10], [104, 11]], feet: [[-78, 9], [-36, 8]], tail: [-106, 100] });
const curious = [...ways(shies, [asks, 2], [pries, 3]), posed({ ears: [[24, 8], [48, 0]], mouth: 'tight' }, pries), posed({ size: [102, 85], at: [27, 87] }, pries)];

const dazzled = posed({ lean: -10, eyes: 'shock', mouth: 'o', ears: [[66, -12], [68, -12]], face: [.5, .06], at: [-6, 95], size: [92, 96], brows: [8, 8] });
// It braces its forelegs like a dog that will not come along, everything loose on it blown towards the pull, and is lifted off all the same.
const drags = posed({ at: [-10, 79], size: [106, 80], lean: -13, face: [.62, .06], ears: [[146, 0], [18, -4]], paws: [[60, 11], [102, 12]], feet: [[-76, 9], [-34, 8]], eyes: 'squint', mouth: 'wail', tail: [-104, 58] });
const lifted = posed({ at: [24, 108], size: [118, 73], lean: -6, face: [.74, .02], ears: [[152, 0], [12, -4]], paws: [[92, 66], [126, 80]], feet: [[-92, 66], [-58, 50]], tail: [-116, 116] }, drags);
const caught = [dazzled, ...ways(dazzled, [drags, 2, quick], [lifted, 2, late])];

const curled = posed({ size: [88, 88], feet: [[-32, 32], [38, 30]], paws: [[-16, 46], [30, 44]], ears: [[-44, 12], [-38, 12]], eyes: 'squint', mouth: 'tight', tail: [-76, 40], face: [.2, .1] });
/** Ears and tail follow the turn, now more and now less. */
const tumble = Array.from({ length: 8 }, (_, i) => {
  const trails = 13 * Math.sin(i * 1.9);
  return posed({ turn: i * 45, ears: [[-40 + trails, 12], [-46 + trails, 14]], tail: [-78 + trails * .5, 40 + trails * 1.3] }, curled);
});

const flat = posed({ at: [0, 62], size: [122, 62], ears: [[82, 0], [80, 0]], feet: [[-74, 8], [76, 8]], paws: [[-58, 14], [64, 14]], eyes: 'squint', mouth: 'wave', face: [.12, .1], tail: [-122, 44] });
const springs = posed({ at: [0, 114], size: [84, 107], ears: [[-52, 10], [-46, 10]], feet: [[-46, 16], [48, 16]], paws: [[-40, 48], [44, 46]], eyes: 'dizzy', mouth: 'wave', face: [.05, .1] });
const dazed = posed({ at: [0, 86], size: [101, 86], ears: [[-26, 22], [-20, 22]], feet: [[-62, 9], [64, 9]], paws: [[-36, 15], [42, 14]], eyes: 'dizzy', mouth: 'wave', face: [0, .06] });
const thud = [flat, between(flat, springs, .6), springs, between(springs, dazed, .6), dazed];

const reels = (lean: number, face: number, up: number, ears: number) => posed({ lean, face: [face, up], ears: [[-26 - ears, 22], [-20 + ears, 22]], at: [lean * .7, 86] }, dazed);
const shakes = (face: number, ears: number, eyes: Pose['eyes']) => posed({ face: [face, .02], eyes, mouth: 'tight', ears: [[4 + ears, face * 26], [4 - ears, -face * 26]], lean: face * 5, at: [0, 89], size: [97, 90] }, dazed);
const dizzy = [
  reels(-9, -.24, .1, -10), reels(-2, 0, .2, 0), reels(9, .26, .1, 10), reels(1, .02, -.06, 0),
  shakes(-.7, 30, 'shut'), shakes(.7, -30, 'shut'), shakes(-.6, 26, 'shut'), shakes(.5, -20, 'shut'),
  posed({ ears: [[2, 14], [4, 14]], feet: [[-54, 9], [58, 8]], face: [.2, 0], look: [.2, 0] }),
];

const eyesIt = posed({ lean: 6, face: [.6, -.24], look: [.8, -.6], ears: [[22, 4], [26, 4]], mouth: 'tight' });
const eyesHim = posed({ lean: -1, face: [.66, .07], look: [.9, .3], ears: [[50, -2], [-8, 18]], brows: [6, 0], mouth: 'tight' });
const regard = [...way(dizzy[8], eyesIt, 3), ...way(eyesIt, eyesHim, 3), posed({ eyes: 'shut' }, eyesHim), posed({ eyes: 'sly', brows: [6, -3] }, eyesHim)];
const schemes = posed({ lean: -5, at: [-2, 95], size: [98, 95], face: [.52, .06], look: [.8, .1], eyes: 'sly', brows: [9, 9], mouth: 'smile', ears: [[40, -4], [42, -4]] });
const idea = way(regard[7], schemes, 4);

const crouch = posed({ at: [2, 71], size: [109, 72], lean: 5, ears: [[4, 10], [8, 10]], face: [.66, 0], look: [.8, 0], paws: [[34, 10], [80, 10]], feet: [[-72, 9], [-32, 8]], tail: [-108, 80] });
const push = posed({ at: [14, 94], size: [110, 82], lean: -24, ears: [[-34, 10], [-28, 10]], face: [.68, .06], look: [.8, 0], paws: [[72, 58], [100, 70]], feet: [[-66, 12], [-34, 8]], tail: [-104, 44] });
const aloft = posed({ at: [6, 104], size: [100, 92], lean: -2, ears: [[-18, 12], [-12, 12]], face: [.66, 0], look: [.8, -.2], paws: [[56, 44], [92, 48]], feet: [[-62, 44], [-28, 38]], tail: [-108, 86] });
const falls = posed({ at: [6, 99], size: [104, 88], lean: 15, ears: [[46, -4], [50, -4]], face: [.68, -.1], look: [.8, -.4], paws: [[64, 24], [98, 26]], feet: [[-68, 60], [-34, 48]], tail: [-96, 122] });
const lands = posed({ at: [6, 67], size: [115, 68], lean: 6, ears: [[58, -8], [60, -8]], face: [.68, -.1], look: [.8, -.4], paws: [[50, 10], [92, 10]], feet: [[-66, 9], [-28, 8]], tail: [-112, 90] });
const leap = [crouch, push, aloft, falls, lands, between(lands, posed({ face: [.6, -.1], look: [.8, -.4] }), .6)];

// Behind the gourd that lies before it. The right paw comes down on the base, and stays there.
const over = posed({ at: [0, 94], face: [.1, -.36], look: [.2, -.9], ears: [[26, 2], [30, 2]], paws: [[-24, 44], [34, 46]], feet: [[-46, 9], [46, 9]] });
const raises = posed({ paws: [[-24, 44], [58, 76]], lean: -3, face: [.2, -.3] }, over);
const pins = posed({ paws: [[-26, 42], [50, 18]], lean: 5, at: [4, 90], size: [97, 90] }, over);
const holds = posed({ paws: [[-56, 20], [50, 18]], lean: -4, at: [-4, 88], size: [98, 88], face: [-.24, -.34], look: [-.4, -.8], eyes: 'sly', mouth: 'smile' }, over);
const pin = [...ways(over, [raises, 2], [pins, 1, late], [holds, 3])];
const shoves = posed({ paws: [[-8, -6], [50, 18]], lean: 4, at: [6, 84], size: [101, 84], face: [.1, -.42], look: [.1, -.9] }, holds);
const throws = posed({ paws: [[34, 0], [50, 18]], lean: 14, at: [14, 86], size: [101, 85], face: [.5, -.26], look: [.8, -.5] }, holds);
const lets = posed({ paws: [[20, 40], [50, 18]], lean: 9, at: [10, 90], size: [97, 91], face: [.66, -.04], look: [.9, 0], ears: [[8, 20], [48, -4]] }, holds);
const swing = ways(holds, [shoves, 3, late], [throws, 2, (t) => t], [lets, 3, quick]);

const aims = posed({ at: [12, 84], size: [100, 86], lean: 13, face: [.7, -.1], look: [.9, .05], eyes: 'sly', mouth: 'tight', ears: [[-22, 8], [-16, 8]], paws: [[0, 44], [50, 18]] });
const winds = posed({ paws: [[-52, 136], [50, 18]], lean: -5, at: [0, 95], size: [95, 97], ears: [[30, -4], [34, -4]], mouth: 'smile', brows: [8, 8] }, aims);
const slaps = posed({ paws: [[34, 38], [50, 18]], lean: 16, at: [12, 80], size: [106, 80], ears: [[66, -10], [68, -10]], eyes: 'squint', mouth: 'smile' }, aims);
const aim = [...way(lets, aims, 3), ...way(aims, winds, 2), slaps];
const braced = (more: number) => posed({ at: [-4 + more, 90], size: [98, 90], lean: -7 + more, face: [.56, .02], eyes: 'squint', mouth: 'smile', ears: [[112 + 7 * more, 6], [16 - 3 * more, -6]], paws: [[8, 40], [50, 18]], tail: [-96, 52] });
const fire = [braced(0), braced(1.6), braced(.4), braced(-1.4)];
const plop = [
  posed({ ears: [[60, -8], [64, -8]], eyes: 'wide', mouth: 'o', face: [.66, .02], look: [.9, 0], paws: [[4, 40], [50, 18]] }), posed({ ears: [[30, 4], [36, 4]], eyes: 'shut', face: [.66, .02], paws: [[2, 34], [50, 18]] }),
  posed({ ears: [[42, 0], [-6, 18]], face: [.66, .02], look: [.9, 0], paws: [[2, 34], [50, 18]], mouth: 'tight' }),
];

const jolted = posed({ at: [-8, 100], size: [90, 99], lean: -12, ears: [[66, -10], [70, -10]], eyes: 'shock', mouth: 'o', face: [.6, .02], look: [.8, 0], paws: [[4, 60], [58, 62]] });
const flees = posed({ at: [-4, 104], size: [92, 96], lean: -14, ears: [[14, 0], [18, 0]], feet: [[-14, 26], [60, 32]], paws: [[8, 58], [64, 58]], eyes: 'wide', mouth: 'o', face: [.6, .02], look: [.8, 0] });
const seats = posed({ at: [-2, 70], size: [110, 72], lean: -5, ears: [[56, -8], [58, -8]], feet: [[-34, 9], [78, 13]], paws: [[-34, 15], [34, 15]], face: [.6, -.04], look: [.8, 0], eyes: 'wide' });
const back = [jolted, flees, posed({ feet: [[-20, 18], [66, 24]] }, flees), seats, posed({ at: [0, 97], size: [92, 97] }, seats)];

const watches = posed({ face: [.62, -.06], look: [.85, -.25], ears: [[18, 6], [22, 6]] });
const winces = posed({ size: [91, 97], at: [-5, 97], lean: -6, ears: [[68, -10], [70, -10]], eyes: 'wide', brows: [7, 7] }, watches);
const nears = posed({ at: [14, 79], size: [108, 77], lean: 7, face: [.74, -.16], look: [.9, -.2], ears: [[40, 2], [44, 2]], paws: [[34, 10], [82, 10]], feet: [[-66, 9], [-28, 8]], tail: [-104, 86] }, watches);
const doubts = posed({ ears: [[50, 0], [-12, 18]], lean: 3, at: [10, 82], size: [104, 81], brows: [6, -2] }, nears);
const hopes = posed({ paws: [[10, 52], [50, 50]], eyes: 'wide', size: [92, 95], at: [2, 95], lean: 3, ears: [[52, -6], [56, -6]], mouth: 'tight', brows: [6, 6] }, watches);
const watch = [watches, winces, posed({ ears: [[42, 0], [44, 0]] }, watches), ...way(watches, nears, 3), doubts, between(doubts, hopes, .55), hopes, posed({ at: [3, 94], size: [93, 94] }, hopes)];

const gathers = posed({ at: [0, 70], size: [111, 71], eyes: 'glad', mouth: 'smile', ears: [[-10, 12], [-6, 12]], paws: [[-40, 34], [46, 34]], face: [.24, .04] });
const leaps = posed({ at: [0, 104], size: [85, 105], eyes: 'glad', mouth: 'open', ears: [[-34, 12], [-28, 12]], paws: [[-74, 138], [80, 138]], feet: [[-34, 14], [38, 14]], face: [.2, .12] });
const floats = posed({ ears: [[64, -8], [66, -8]], feet: [[-50, 26], [54, 26]], size: [91, 98] }, leaps);
const beams = posed({ eyes: 'glad', mouth: 'smile', face: [.2, .1], ears: [[26, -4], [28, -4]], paws: [[-16, 40], [34, 40]] });
const joy = [gathers, leaps, floats, posed({ paws: [[-60, 110], [66, 110]] }, floats), posed({ at: [0, 68], size: [112, 70] }, beams), beams, posed({ lean: -9, at: [-6, 92], ears: [[8, 6], [44, -6]] }, beams), posed({ lean: 9, at: [6, 92], ears: [[44, -6], [8, 6]] }, beams)];

// The gourd with the hat on it stands at its right hand. It flicks the hat into the air and has all that time for the rest.
const [idly, wards] = [[-26, 34], [-30, 50]] as const;
const reaches = posed({ behind: 'right', paws: [idly, [112, 100]], face: [.62, .1], look: [.8, .3], at: [6, 94], lean: 6, ears: [[26, 0], [30, 0]] });
const grips = posed({ behind: 'right', paws: [idly, [116, 113]], face: [.62, .14], look: [.8, .4], at: [8, 95], lean: 8, eyes: 'sly', mouth: 'smile', ears: [[34, -2], [38, -2]] });
const winds_ = posed({ behind: 'right', paws: [wards, [112, 100]], lean: -9, at: [-6, 84], size: [103, 83], face: [.56, .08], eyes: 'squint', mouth: 'smile', ears: [[-10, 10], [-4, 10]] });
const flicks = posed({ behind: 'right', paws: [wards, [102, 184]], lean: -4, at: [2, 103], size: [86, 103], face: [.4, .3], look: [.5, 1], eyes: 'wide', mouth: 'smile', ears: [[60, -8], [62, -8]], feet: [[-44, 14], [44, 14]] });
const follows = posed({ behind: 'right', paws: [idly, [112, 150]], lean: -7, at: [-2, 95], face: [.26, .42], look: [.2, 1], mouth: 'smile', ears: [[36, 4], [38, 4]] });
const plugs = posed({ behind: 'right', paws: [idly, [114, 150]], lean: 7, at: [8, 94], face: [.66, .06], look: [.9, .1], eyes: 'sly', mouth: 'tight', ears: [[24, 0], [28, 0]] });
const corks = posed({ behind: 'right', paws: [idly, [116, 128]], lean: 11, at: [10, 88], size: [99, 87], eyes: 'glad', mouth: 'smile', ears: [[50, -6], [52, -6]] }, plugs);
const doff_ = [reaches, grips, winds_, flicks, follows, plugs, corks];
const hooks = posed({ behind: 'right', paws: [idly, [118, 86]], lean: 10, at: [10, 86], size: [100, 85], face: [.66, -.16], look: [.9, -.4], mouth: 'small', ears: [[14, 4], [18, 4]] });
const hoists = posed({ behind: 'right', paws: [idly, [108, 142]], lean: -4, at: [0, 94], face: [.5, .06], look: [.8, .1], eyes: 'open', ears: [[-6, 12], [-2, 12]] });
const swings_ = posed({ paws: [idly, [62, 196]], behind: 'right', lean: -8, at: [-4, 92], face: [.3, -.04], look: [.3, -.3], ears: [[10, 10], [26, 0]] });
const ducks = posed({ paws: [wards, [10, 188]], behind: 'right', lean: 4, at: [2, 78], size: [106, 78], face: [.24, -.24], eyes: 'shut', ears: [[-26, 14], [-22, 14]] });
const slips = posed({ behind: 'right', paws: [[-40, 62], [108, 96]], lean: -3, at: [0, 90], size: [98, 90], face: [.3, -.16], look: [.3, -.7], ears: [[44, -4], [46, -4]] });
const admires = posed({ paws: [idly, [50, 40]], lean: 5, at: [4, 90], face: [.44, -.3], look: [.6, -.9], ears: [[24, 2], [28, 2]] });
const sling = [hooks, hoists, swings_, ducks, slips, admires, posed({ eyes: 'glad', mouth: 'smile', paws: [idly, [80, 58]] }, admires)];

const awaits = posed({ lean: -4, at: [0, 93], face: [.1, .36], look: [-.2, 1], mouth: 'smile', ears: [[4, 12], [8, 12]], tail: [-116, 104], paws: [[-26, 34], [44, 36]] });
const bonks = posed({ at: [0, 79], size: [106, 79], eyes: 'shut', mouth: 'smile', face: [.12, .02], ears: [[-26, 18], [-24, 18]] });
const boings = posed({ at: [0, 98], size: [90, 98], eyes: 'wide', look: [0, 1], mouth: 'small', face: [.14, .1], ears: [[26, 4], [28, 4]] });
const tidy = posed({ ears: [[-2, 18], [0, 18]], eyes: 'glad', mouth: 'smile', face: [.2, .06] });
const tips = posed({ behind: 'right', paws: [idly, [86, 160]], lean: 5, at: [3, 91], eyes: 'sly', brows: [7, 7], face: [.3, .02], look: [.4, .1] }, tidy);
const don = [awaits, bonks, boings, tidy, tips, posed({ paws: [idly, [50, 44]] }, tidy)];
const swells = posed({ behind: 'both', at: [-4, 99], size: [92, 98], lean: -8, face: [.36, .2], eyes: 'sly', brows: [8, 8], paws: [[-66, 62], [-54, 56]], ears: [[-2, 18], [0, 18]], mouth: 'smile' });
const proud = [between(tidy, swells, .6), swells, posed({ eyes: 'shut' }, swells), posed({ face: [.7, .1], lean: -3 }, swells)];

/** One foot after the other, the ball rolling from side to side over them, the tail against it, and the paws behind its back. */
const stroll = Array.from({ length: 12 }, (_, i) => {
  const foot = (phase: number): [number, number] => {
    const t = ((phase % 1) + 1) % 1;
    return t < .5 ? [46 - 184 * t, 8] : [-46 + 184 * (t - .5), 8 + 26 * Math.sin((t - .5) * 2 * Math.PI)];
  };
  const a = i / 12 * 2 * Math.PI;
  return posed({
    behind: 'both', at: [4 * Math.sin(a), 99 + 5 * Math.cos(2 * a + .5)], size: [92 - 2 * Math.cos(2 * a + .5), 97 + 2.5 * Math.cos(2 * a + .5)], lean: 1 + 9 * Math.sin(a), face: [.7, .1], look: [.8, 0],
    ears: [[-4 + 11 * Math.sin(2 * a - .8), 18], [-2 + 11 * Math.sin(2 * a - 1.1), 18]], feet: [foot(i / 12), foot(i / 12 + .5)], paws: [[-70, 66], [-60, 60]],
    tail: [-100 - 7 * Math.sin(a - .5), 54 + 13 * Math.sin(2 * a - 1.4)], eyes: 'glad', mouth: 'smile', brows: [4, 4],
  });
});

/** By the scruff of its neck, beside the hat: it hangs long and stiff, looks up at him, and at last tries a smile. */
const dangles = posed({ at: [0, 98], size: [86, 103], lean: -5, face: [.6, .14], look: [.9, .5], ears: [[60, -8], [64, -8]], paws: [[-16, 40], [34, 38]], feet: [[-36, -4], [24, -9]], tail: [-74, 14], eyes: 'wide', mouth: 'tight', brows: [8, 8] });
const held = [posed({ eyes: 'shock', mouth: 'o', ears: [[74, -12], [78, -12]] }, dangles), dangles, posed({ eyes: 'open', mouth: 'smile', ears: [[2, 18], [6, 18]], brows: [10, 10], paws: [[-6, 44], [26, 43]] }, dangles)];

const innocent = posed({ face: [.02, .06], look: [0, .1], ears: [[14, 10], [16, 10]] });
const glances = posed({ face: [.68, .06], look: [.95, .1], ears: [[40, 0], [44, 0]], lean: -3 });
const compose = [innocent, posed({ eyes: 'shut' }, innocent), glances, between(glances, berry, .6), berry];

export const POSES = {
  idle, heed, reach, freeze, curious, caught, tumble, thud, dizzy, regard, idea, leap, pin, swing, aim, fire, plop, back, watch, joy, doff: doff_, sling, don, proud, stroll, held, compose,
} as const satisfies Readonly<Record<string, readonly Pose[]>>;

const sleeve = (shoulder: Sleeve['shoulder'], wrist: Sleeve['wrist'], corner: Sleeve['corner'], sags: number, waves: number, gapes: number): Sleeve => ({ shoulder, wrist, corner, sags, waves, gapes });
/** The sleeve that throws the gourd, and the same as the light drags it out of the reeds, flapping harder and harder. */
export const SLEEVES = {
  fling: [
    sleeve([124, 62], [88, 170], [-8, -98], 6, 0, 20), sleeve([120, 74], [26, 178], [14, -100], 10, 8, 24), sleeve([116, 84], [-52, 144], [38, -92], 14, 14, 28), sleeve([116, 84], [-78, 100], [32, -96], 18, 6, 28),
    sleeve([118, 80], [-66, 70], [-2, -100], 22, -8, 24), sleeve([122, 72], [-28, 58], [-28, -88], 18, -14, 22), sleeve([124, 62], [26, 46], [-12, -78], 12, -4, 20), sleeve([126, 50], [72, 36], [2, -66], 8, 0, 18),
  ],
  drag: [
    sleeve([126, 58], [68, 88], [-16, -78], 14, 0, 24), sleeve([124, 66], [28, 106], [-34, -82], 18, 10, 30), sleeve([122, 72], [-14, 116], [-48, -78], 20, 16, 36), sleeve([120, 76], [-46, 120], [-56, -74], 18, 18, 40),
    ...Array.from({ length: 8 }, (_, i) => {
      // It streams towards the opening with its mouth wide open, and every wave of the cloth runs out at the corner.
      const beat = i * 1.57;
      const a = Math.PI + .92 + .26 * Math.sin(beat);
      return sleeve([118 - i, 78 + i], [-56 - 1.4 * i, 121 + 4 * Math.sin(beat + 1)], [96 * Math.cos(a), 96 * Math.sin(a)], 18 + 10 * Math.cos(beat), 20 * Math.sin(beat - 1.2), 38 + 8 * Math.cos(beat + .6));
    }),
  ],
} as const satisfies Readonly<Record<string, readonly Sleeve[]>>;
